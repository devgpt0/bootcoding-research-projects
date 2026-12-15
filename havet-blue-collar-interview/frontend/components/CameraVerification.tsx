"use client";

import { useEffect, useRef, useState } from "react";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { T } from "@/lib/i18n";
import styles from "./CameraVerification.module.css";

type CameraPhase = "idle" | "preview" | "testing" | "verified" | "error";
type CameraErrorKey =
  | "cameraErrorDenied"
  | "cameraErrorNotFound"
  | "cameraErrorBusy"
  | "cameraErrorDisconnected"
  | "cameraErrorBrowser"
  | "cameraErrorNoFrames"
  | "cameraErrorGeneric";

type TrackListener = { track: MediaStreamTrack; handler: () => void };
type FaceFeedbackKey =
  | "cameraFaceLoading"
  | "cameraFaceNoFace"
  | "cameraFaceMultiple"
  | "cameraFaceTooSmall"
  | "cameraFaceCropped"
  | "cameraFaceOffCenter"
  | "cameraFaceHold"
  | "cameraFaceTimeout"
  | "cameraFaceUnavailable";
type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: (now: number, metadata: { presentedFrames: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

function getFaceFramingStatus(
  landmarks: { x: number; y: number }[],
  video: HTMLVideoElement,
  preview: HTMLDivElement
): Exclude<FaceFeedbackKey, "cameraFaceLoading" | "cameraFaceHold" | "cameraFaceTimeout" | "cameraFaceUnavailable"> | null {
  if (!landmarks.length) return "cameraFaceNoFace";

  // The preview uses object-fit: contain. Map model coordinates into the
  // visible video area so portrait phone cameras are checked correctly too.
  const sourceAspect = video.videoWidth / video.videoHeight;
  const previewAspect = preview.clientWidth / preview.clientHeight;
  const visibleWidth = sourceAspect < previewAspect ? sourceAspect / previewAspect : 1;
  const visibleHeight = sourceAspect > previewAspect ? previewAspect / sourceAspect : 1;
  const offsetX = (1 - visibleWidth) / 2;
  const offsetY = (1 - visibleHeight) / 2;
  const points = landmarks.map((point) => ({
    x: offsetX + point.x * visibleWidth,
    y: offsetY + point.y * visibleHeight,
  }));

  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  const width = maxX - minX;
  const height = maxY - minY;

  // These points cover the forehead, chin, both cheeks, both outer eyes,
  // nose and lips. Requiring them inside the visible preview rejects a
  // cropped or partly out-of-frame face.
  const framingPoints = [10, 152, 234, 454, 33, 263, 1, 13, 14];
  if (
    framingPoints.some((index) => {
      const point = points[index];
      return !point || point.x < 0.035 || point.x > 0.965 || point.y < 0.035 || point.y > 0.965;
    }) || minX < 0.025 || maxX > 0.975 || minY < 0.025 || maxY > 0.975
  ) return "cameraFaceCropped";

  if (width < 0.2 || height < 0.26) return "cameraFaceTooSmall";
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  if (centerX < 0.25 || centerX > 0.75 || centerY < 0.18 || centerY > 0.82) {
    return "cameraFaceOffCenter";
  }
  return null;
}

function getCameraError(error: unknown): CameraErrorKey {
  if (!(error instanceof Error)) return "cameraErrorGeneric";
  switch (error.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "cameraErrorDenied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "cameraErrorNotFound";
    case "NotReadableError":
    case "AbortError":
      return "cameraErrorBusy";
    case "SecurityError":
    case "TypeError":
      return "cameraErrorBrowser";
    case "NoVideoFramesError":
      return "cameraErrorNoFrames";
    default:
      return "cameraErrorGeneric";
  }
}

function detectVideoFrame(landmarker: FaceLandmarker, video: HTMLVideoElement, timestamp: number) {
  // MediaPipe's WASM runtime writes this informational startup line to stderr.
  // Next's dev overlay treats stderr as a runtime error, so filter only this
  // known message while inference runs. Actual errors still reach the caller.
  if (process.env.NODE_ENV === "production") {
    return landmarker.detectForVideo(video, timestamp);
  }

  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    if (String(args[0]).includes("INFO: Created TensorFlow Lite XNNPACK delegate for CPU.")) return;
    originalError(...args);
  };
  try {
    return landmarker.detectForVideo(video, timestamp);
  } finally {
    console.error = originalError;
  }
}

export default function CameraVerification({
  t,
  onVerificationChange,
  onContinue,
}: {
  t: T;
  onVerificationChange: (verified: boolean) => void;
  onContinue: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewFrameRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const listenersRef = useRef<TrackListener[]>([]);
  const mountedRef = useRef(true);
  const testGenerationRef = useRef(0);
  const lastVideoTimestampRef = useRef(0);
  const [phase, setPhase] = useState<CameraPhase>("idle");
  const [errorKey, setErrorKey] = useState<CameraErrorKey | null>(null);
  const [faceFeedback, setFaceFeedback] = useState<FaceFeedbackKey | null>(null);

  function stopStream() {
    testGenerationRef.current += 1;
    for (const { track, handler } of listenersRef.current) {
      track.removeEventListener("ended", handler);
      track.removeEventListener("mute", handler);
    }
    listenersRef.current = [];
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      testGenerationRef.current += 1;
      for (const { track, handler } of listenersRef.current) {
        track.removeEventListener("ended", handler);
        track.removeEventListener("mute", handler);
      }
      listenersRef.current = [];
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      faceLandmarkerRef.current?.close();
      faceLandmarkerRef.current = null;
    };
  }, []);

  function listenForDisconnect(stream: MediaStream) {
    const handleDisconnect = () => {
      if (streamRef.current !== stream) return;
      testGenerationRef.current += 1;
      for (const { track, handler } of listenersRef.current) {
        track.removeEventListener("ended", handler);
        track.removeEventListener("mute", handler);
      }
      listenersRef.current = [];
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setErrorKey("cameraErrorDisconnected");
      setPhase("error");
      onVerificationChange(false);
    };

    for (const track of stream.getVideoTracks()) {
      track.addEventListener("ended", handleDisconnect);
      // A track may be briefly muted while the browser initializes it. The
      // actual frame test below detects a persistent camera failure without
      // treating that normal startup transition as a disconnect.
      listenersRef.current.push({ track, handler: handleDisconnect });
    }
  }

  async function getFaceLandmarker() {
    if (faceLandmarkerRef.current) return faceLandmarkerRef.current;

    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const landmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "/mediapipe/face_landmarker.task",
        delegate: "CPU",
      },
      runningMode: "VIDEO",
      numFaces: 2,
      minFaceDetectionConfidence: 0.65,
      minFacePresenceConfidence: 0.65,
      minTrackingConfidence: 0.65,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });

    if (!mountedRef.current) {
      landmarker.close();
      throw new DOMException("Face check was cancelled.", "AbortError");
    }
    faceLandmarkerRef.current = landmarker;
    return landmarker;
  }

  function checkFaceFraming(
    landmarker: FaceLandmarker,
    video: HTMLVideoElement,
    preview: HTMLDivElement,
    stream: MediaStream,
    generation: number
  ) {
    return new Promise<boolean>((resolve, reject) => {
      let frameId = 0;
      let lastCheckAt = 0;
      let stableSince: number | null = null;
      let feedback = "";
      let settled = false;
      const deadline = performance.now() + 20_000;
      const finish = (success: boolean) => {
        if (settled) return;
        settled = true;
        window.cancelAnimationFrame(frameId);
        resolve(success);
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        window.cancelAnimationFrame(frameId);
        reject(error);
      };
      const setFeedback = (next: FaceFeedbackKey) => {
        if (feedback !== next) {
          feedback = next;
          setFaceFeedback(next);
        }
      };

      const scan = (now: number) => {
        if (!mountedRef.current || generation !== testGenerationRef.current) {
          finish(false);
          return;
        }
        const track = stream.getVideoTracks()[0];
        if (!track || track.readyState !== "live" || track.muted) {
          fail(new DOMException("Camera stream stopped.", "NotReadableError"));
          return;
        }
        if (now >= deadline) {
          setFeedback("cameraFaceTimeout");
          finish(false);
          return;
        }

        // Ten inferences per second are sufficient for framing and keep the
        // camera check responsive on mid-range phones.
        if (
          now - lastCheckAt >= 100 &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          !video.paused &&
          !video.ended &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          lastCheckAt = now;
          const timestamp = Math.max(Math.round(now), lastVideoTimestampRef.current + 1);
          lastVideoTimestampRef.current = timestamp;
          try {
            const result = detectVideoFrame(landmarker, video, timestamp);
            let status: ReturnType<typeof getFaceFramingStatus> | "cameraFaceMultiple" = null;
            if (!result.faceLandmarks.length) status = "cameraFaceNoFace";
            else if (result.faceLandmarks.length !== 1) status = "cameraFaceMultiple";
            else status = getFaceFramingStatus(result.faceLandmarks[0], video, preview);

            if (status) {
              stableSince = null;
              setFeedback(status);
            } else {
              stableSince ??= now;
              if (now - stableSince >= 1_400) {
                setFaceFeedback(null);
                finish(true);
                return;
              }
              setFeedback("cameraFaceHold");
            }
          } catch (error) {
            fail(error);
            return;
          }
        }
        frameId = window.requestAnimationFrame(scan);
      };

      setFeedback("cameraFaceLoading");
      frameId = window.requestAnimationFrame(scan);
    });
  }

  async function enableCamera() {
    setErrorKey(null);
    setFaceFeedback(null);
    setPhase("testing");
    onVerificationChange(false);
    stopStream();

    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new DOMException("Camera access requires a secure browser context.", "SecurityError");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user" },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((item) => item.stop());
        return;
      }
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== "live") {
        stream.getTracks().forEach((item) => item.stop());
        throw new DOMException("No live video track was returned.", "NotFoundError");
      }

      streamRef.current = stream;
      listenForDisconnect(stream);
      if (!videoRef.current) throw new DOMException("Video preview is unavailable.", "NotReadableError");
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (mountedRef.current && streamRef.current === stream) setPhase("preview");
    } catch (error) {
      stopStream();
      if (mountedRef.current) {
        setErrorKey(getCameraError(error));
        setPhase("error");
      }
    }
  }

  async function testCamera() {
    const stream = streamRef.current;
    const video = videoRef.current;
    if (!stream || !video) {
      setErrorKey("cameraErrorDisconnected");
      setPhase("error");
      return;
    }

    setErrorKey(null);
    setFaceFeedback("cameraFaceLoading");
    setPhase("testing");
    const generation = ++testGenerationRef.current;
    try {
      await video.play();
      await new Promise<void>((resolve, reject) => {
        const videoWithFrames = video as VideoWithFrameCallback;
        let settled = false;
        let frameId = 0;
        let videoFrameId = 0;
        let timeoutId = 0;
        const track = stream.getVideoTracks()[0];
        const cleanup = () => {
          window.cancelAnimationFrame(frameId);
          window.clearTimeout(timeoutId);
          track?.removeEventListener("ended", onTrackEnded);
          if (videoFrameId && videoWithFrames.cancelVideoFrameCallback) {
            videoWithFrames.cancelVideoFrameCallback(videoFrameId);
          }
        };
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (error) reject(error);
          else resolve();
        };
        const onTrackEnded = () => finish(new DOMException("Camera stream stopped.", "NotReadableError"));
        track?.addEventListener("ended", onTrackEnded, { once: true });
        timeoutId = window.setTimeout(() => {
          finish(new DOMException("No camera frames received.", "NoVideoFramesError"));
        }, 6000);
        const isStreamLive = () => {
          if (!mountedRef.current || generation !== testGenerationRef.current) {
            finish(new DOMException("Camera test was cancelled.", "AbortError"));
            return false;
          }
          if (!track || track.readyState !== "live" || track.muted) {
            finish(new DOMException("Camera stream stopped.", "NotReadableError"));
            return false;
          }
          return true;
        };
        const hasVideo = () =>
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0;

        // requestVideoFrameCallback fires only after the browser presents a
        // camera frame. This is more dependable for live streams on mobile,
        // where currentTime is not consistently advanced.
        if (videoWithFrames.requestVideoFrameCallback) {
          const waitForPresentedFrame = () => {
            videoFrameId = videoWithFrames.requestVideoFrameCallback!(() => {
              if (!isStreamLive()) return;
              if (hasVideo()) finish();
              else waitForPresentedFrame();
            });
          }
          waitForPresentedFrame();
        } else {
          const initialTime = video.currentTime;
          const initialFrameCount = video.getVideoPlaybackQuality?.().totalVideoFrames;
          const startedAt = performance.now();
          const checkFrame = () => {
            if (!isStreamLive()) return;
            const currentFrameCount = video.getVideoPlaybackQuality?.().totalVideoFrames;
            const frameAdvanced = initialFrameCount !== undefined && currentFrameCount !== undefined
              ? currentFrameCount > initialFrameCount
              : video.currentTime > initialTime;
            if (hasVideo() && frameAdvanced) {
              finish();
              return;
            }
            if (performance.now() - startedAt > 6000) {
              finish(new DOMException("No camera frames received.", "NoVideoFramesError"));
              return;
            }
            frameId = window.requestAnimationFrame(checkFrame);
          };
          frameId = window.requestAnimationFrame(checkFrame);
        }
      });

      if (!mountedRef.current || generation !== testGenerationRef.current) return;
      if (streamRef.current !== stream || stream.getVideoTracks()[0]?.readyState !== "live") {
        throw new DOMException("Camera stream stopped.", "NotReadableError");
      }

      const preview = previewFrameRef.current;
      if (!preview) throw new Error("Camera preview is unavailable.");

      let landmarker: FaceLandmarker;
      try {
        landmarker = await getFaceLandmarker();
      } catch {
        if (!mountedRef.current || generation !== testGenerationRef.current) return;
        setFaceFeedback("cameraFaceUnavailable");
        setPhase("preview");
        return;
      }

      if (!mountedRef.current || generation !== testGenerationRef.current) return;
      const faceVerified = await checkFaceFraming(landmarker, video, preview, stream, generation);
      if (!mountedRef.current || generation !== testGenerationRef.current) return;
      if (!faceVerified) {
        setPhase("preview");
        return;
      }

      setErrorKey(null);
      setFaceFeedback(null);
      setPhase("verified");
      onVerificationChange(true);
    } catch (error) {
      if (mountedRef.current && generation === testGenerationRef.current) {
        stopStream();
        setErrorKey(getCameraError(error));
        setPhase("error");
        onVerificationChange(false);
      }
    }
  }

  const action = phase === "idle"
    ? enableCamera
    : phase === "preview"
      ? testCamera
      : phase === "error"
        ? enableCamera
      : undefined;
  const actionLabel = phase === "idle"
    ? t("cameraEnable")
    : phase === "preview"
      ? t(faceFeedback === "cameraFaceTimeout" || faceFeedback === "cameraFaceUnavailable" ? "cameraFaceRetry" : "cameraTest")
      : phase === "error"
        ? t("cameraRetry")
        : t("cameraTesting");

  return (
    <section className={styles.screen} aria-labelledby="camera-title">
      <div className={styles.intro}>
        <span className={styles.badge} aria-hidden="true">?</span>
        <h2 id="camera-title">{t("cameraTitle")}</h2>
        <p>{t("cameraDescription")}</p>
      </div>

      <div className={styles.cameraGuide}>
        <strong>{t("cameraGuideTitle")}</strong>
        <ul>
          <li>{t("cameraGuide1")}</li>
          <li>{t("cameraGuide2")}</li>
          <li>{t("cameraGuide3")}</li>
        </ul>
      </div>

      <div className={styles.previewFrame} ref={previewFrameRef}>
        <video
          ref={videoRef}
          className={styles.preview}
          autoPlay
          muted
          playsInline
          aria-label={t("cameraPreviewLabel")}
        />
        {!streamRef.current && <p className={styles.previewPlaceholder}>{t("cameraPreviewPrompt")}</p>}
      </div>
      <p className={styles.privacyNote}>{t("cameraFacePrivacy")}</p>

      {phase === "testing" ? (
        <p className={faceFeedback && !["cameraFaceLoading", "cameraFaceHold"].includes(faceFeedback) ? styles.faceStatusWarning : styles.status} role="status">
          {t(faceFeedback ?? "cameraTesting")}
        </p>
      ) : null}

      {phase === "preview" && faceFeedback && (
        <p className={faceFeedback === "cameraFaceUnavailable" || faceFeedback === "cameraFaceTimeout" ? styles.faceStatusWarning : styles.status} role="status">
          {t(faceFeedback)}
        </p>
      )}

      {errorKey && (
        <div className={styles.errorBox} role="alert">
          <strong>{t(errorKey)}</strong>
          <p>{t(errorKey === "cameraErrorDenied" ? "cameraDeniedTroubleshootTitle" : "cameraTroubleshootTitle")}</p>
          <ol>
            {errorKey === "cameraErrorDenied" ? (
              <>
                <li>{t("cameraDeniedTroubleshoot1")}</li>
                <li>{t("cameraDeniedTroubleshoot2")}</li>
                <li>{t("cameraDeniedTroubleshoot3")}</li>
              </>
            ) : (
              <>
                <li>{t("cameraTroubleshoot1")}</li>
                <li>{t("cameraTroubleshoot2")}</li>
                <li>{t("cameraTroubleshoot3")}</li>
              </>
            )}
          </ol>
        </div>
      )}

      {action && (
        <button className={styles.primaryButton} type="button" onClick={() => void action()} disabled={phase === "testing"}>
          {actionLabel}
        </button>
      )}
      {phase === "verified" && (
        <div className={styles.successOverlay}>
          <section className={styles.successDialog} role="dialog" aria-modal="true" aria-labelledby="camera-success-title">
            <span className={styles.successMark} aria-hidden="true">✓</span>
            <h2 id="camera-success-title">{t("cameraVerifiedTitle")}</h2>
            <p>{t("cameraSuccess")}</p>
            <button className={styles.continueButton} type="button" onClick={onContinue}>
              {t("cameraContinue")}
              <span aria-hidden="true">→</span>
            </button>
          </section>
        </div>
      )}
    </section>
  );
}

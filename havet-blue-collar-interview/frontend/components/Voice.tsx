"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "@/lib/config";
import { byteTimeDomainRms, createSilenceDetector, transitionVoiceState, type VoiceState } from "@/lib/voice-recording.mjs";
import Icon from "./Icon";

let microphonePermissionGranted = false;

export function VoicePlayer({ blob, label }: { blob: Blob; label: string }) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(blob);

    if (ref.current) {
      ref.current.src = url;
    }

    return () => URL.revokeObjectURL(url);
  }, [blob]);

  return <audio ref={ref} className="player" controls aria-label={label} />;
}

export function VoiceAnswerPlayer({
  blob,
  label,
}: {
  blob: Blob;
  label: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const url = URL.createObjectURL(blob);
    audio.src = url;
    return () => {
      audio.pause();
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  }

  return (
    <div className="answer-playback">
      <audio ref={audioRef} preload="metadata" onEnded={() => setPlaying(false)} />
      <button type="button" className="answer-play-button" aria-label={label} onClick={() => void togglePlayback()}>
        <Icon name="speaker" size={26} />
      </button>
    </div>
  );
}

type Status = VoiceState;
type RecorderError = "micDenied" | "micNotFound" | "micGenericError" | "quietEnvironmentPrompt";

type TranscriptResponse = {
  transcript?: unknown;
  error?: unknown;
};

async function transcribeWithSarvam(
  blob: Blob,
  language: string,
  duration: number,
  signal: AbortSignal
): Promise<string> {
  const extension = blob.type.includes("mp4")
    ? "m4a"
    : blob.type.includes("ogg")
      ? "ogg"
      : "webm";
  const form = new FormData();
  form.append("audio", blob, "answer." + extension);
  form.set("language", language);
  form.set("duration", String(duration));

  const response = await fetch("/api/stt", {
    method: "POST",
    body: form,
    signal,
  });
  const result = (await response.json().catch(() => null)) as TranscriptResponse | null;

  if (!response.ok) {
    throw new Error(typeof result?.error === "string" ? result.error : "Transcription failed");
  }

  if (typeof result?.transcript !== "string") {
    throw new Error("Sarvam returned no transcript");
  }

  return result.transcript.trim();
}

/** Records locally; sends only the finished answer through the existing STT/application APIs. */
export function useRecorder(language = "en", transcribe = false, onQuietPrompt?: () => void) {
  const [status, setStatus] = useState<Status>(microphonePermissionGranted ? "idle" : "permission");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [text, setText] = useState("");
  const [errorKey, setErrorKey] = useState<RecorderError | null>(null);
  const [transcriptionFailed, setTranscriptionFailed] = useState(false);
  const [level, setLevel] = useState(0);

  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analysisFrameRef = useRef<number | null>(null);
  const keep = useRef(false);
  const mounted = useRef(false);
  const recordingStartedAt = useRef(0);
  const transcriptionId = useRef(0);
  const transcriptionAbort = useRef<AbortController | null>(null);
  const detectorRef = useRef<ReturnType<typeof createSilenceDetector> | null>(null);
  const stateRef = useRef<Status>(status);

  function move(event: Parameters<typeof transitionVoiceState>[1]) {
    setStatus((previous) => {
      const next = transitionVoiceState(previous, event);
      stateRef.current = next;
      return next;
    });
  }

  const releaseStream = useCallback(() => {
    if (analysisFrameRef.current !== null) cancelAnimationFrame(analysisFrameRef.current);
    analysisFrameRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  }, []);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      keep.current = false;
      transcriptionId.current += 1;
      transcriptionAbort.current?.abort();
      transcriptionAbort.current = null;

      releaseStream();
      if (recorder.current?.state === "recording") {
        recorder.current.stop();
      }
    };
  }, [releaseStream]);

  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
    if (analysisFrameRef.current !== null) cancelAnimationFrame(analysisFrameRef.current);
    analysisFrameRef.current = null;
    setLevel(0);
  }

  function mapMicError(error: unknown): RecorderError {
    const name = error instanceof DOMException ? error.name : "";
    if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(name)) return "micDenied";
    if (["NotFoundError", "DevicesNotFoundError", "OverconstrainedError"].includes(name)) return "micNotFound";
    return "micGenericError";
  }

  async function allowMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorKey("micGenericError");
      move("FAIL");
      return;
    }
    setErrorKey(null);
    move("REQUEST");
    try {
      const temporaryStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      temporaryStream.getTracks().forEach((track) => track.stop());
      microphonePermissionGranted = true;
      move("ALLOWED");
    } catch (error) {
      setErrorKey(mapMicError(error));
      move("FAIL");
    }
  }

  async function start() {
    setErrorKey(null);
    setTranscriptionFailed(false);
    setText("");
    setBlob(null);
    setLevel(0);
    move("REQUEST");
    keep.current = true;
    transcriptionId.current += 1;
    transcriptionAbort.current?.abort();
    transcriptionAbort.current = null;

    let stream: MediaStream | undefined;

    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("Microphone unavailable", "NotFoundError");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });

      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const mimeTypes = ["audio/webm;codecs=opus", "audio/mp4"];
      let rec: MediaRecorder | undefined;
      for (const mimeType of mimeTypes) {
        if (typeof MediaRecorder.isTypeSupported === "function" && !MediaRecorder.isTypeSupported(mimeType)) continue;
        try {
          rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 });
          break;
        } catch {
          // Try the next browser-supported recording format, including iOS MP4.
        }
      }
      if (!rec) rec = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      const analysisStartedAt = performance.now();
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) throw new DOMException("Audio level detection unavailable", "NotSupportedError");
      const context = new AudioContextConstructor();
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      streamRef.current = stream;
      audioContextRef.current = context;
      sourceRef.current = source;
      analyserRef.current = analyser;
      detectorRef.current = createSilenceDetector({ maxDurationMs: MAX_VOICE_SECONDS * 1_000 });

      const samples = new Uint8Array(analyser.fftSize);
      let lastUiUpdate = 0;
      const analyzeMic = (now: number) => {
        if (!mounted.current || recorder.current !== rec || rec.state !== "recording") return;
        analyser.getByteTimeDomainData(samples);
        const rms = byteTimeDomainRms(samples);
        const result = detectorRef.current?.update(rms, now - analysisStartedAt);
        if (now - lastUiUpdate >= 90) {
          lastUiUpdate = now;
          setLevel(Math.min(1, rms * 7));
        }
        if (result?.action === "quiet") {
          keep.current = false;
          setErrorKey("quietEnvironmentPrompt");
          move("QUIET");
          onQuietPrompt?.();
          rec.stop();
          return;
        }
        if (result?.action === "stop") {
          stop();
          return;
        }
        analysisFrameRef.current = requestAnimationFrame(analyzeMic);
      };

      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      rec.onerror = () => {
        if (!mounted.current || recorder.current !== rec) return;
        keep.current = false;
        setErrorKey("micGenericError");
        move("FAIL");
        releaseStream();
      };

      rec.onstop = () => {
        releaseStream();

        if (recorder.current !== rec) return;
        recorder.current = null;
        if (!mounted.current) return;

        if (!keep.current || !chunks.length) {
          if (stateRef.current === "recording") move("CANCEL");
          return;
        }

        const recording = new Blob(chunks, { type: rec.mimeType });
        setBlob(recording);

        if (!transcribe) {
          move("CONFIRM");
          return;
        }

        const duration = Math.floor((Date.now() - startedAt) / 1000);
        if (duration >= MAX_VOICE_SECONDS) {
          setTranscriptionFailed(true);
          move("CONFIRM");
          return;
        }

        const id = ++transcriptionId.current;
        const controller = new AbortController();
        transcriptionAbort.current = controller;
        move("STOP");

        void transcribeWithSarvam(recording, language, duration, controller.signal)
          .then((transcript) => {
            if (mounted.current && keep.current && transcriptionId.current === id) {
              setText(transcript);
              setTranscriptionFailed(!transcript);
            }
          })
          .catch(() => {
            if (mounted.current && keep.current && transcriptionId.current === id) {
              setTranscriptionFailed(true);
            }
          })
          .finally(() => {
            if (transcriptionAbort.current === controller) {
              transcriptionAbort.current = null;
            }
            if (mounted.current && transcriptionId.current === id) {
              move("CONFIRM");
            }
          });
      };

      recorder.current = rec;
      for (const track of stream.getAudioTracks()) {
        track.onended = () => {
          if (recorder.current !== rec || rec.state !== "recording") return;
          keep.current = false;
          setErrorKey("micGenericError");
          move("FAIL");
          rec.stop();
        };
      }
      recordingStartedAt.current = startedAt;
      rec.start();
      move("READY");
      analysisFrameRef.current = requestAnimationFrame(analyzeMic);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      releaseStream();

      if (mounted.current) {
        keep.current = false;
        setErrorKey(mapMicError(error));
        move("FAIL");
      }
    }
  }

  function discard() {
    keep.current = false;
    transcriptionId.current += 1;
    transcriptionAbort.current?.abort();
    transcriptionAbort.current = null;
    stop();
    if (recorder.current?.state !== "recording") recorder.current = null;
    releaseStream();
    setBlob(null);
    setText("");
    setErrorKey(null);
    setTranscriptionFailed(false);
    move("CANCEL");
  }

  return {
    status,
    level,
    blob,
    text,
    errorKey,
    transcriptionFailed,
    allowMicrophone,
    start,
    stop,
    discard,
  };
}


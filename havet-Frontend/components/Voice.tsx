
"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "@/lib/config";
import type { T } from "@/lib/i18n";
import Icon from "./Icon";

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

type Status = "idle" | "asking" | "recording";

type SpeechAlternative = {
  transcript: string;
};

type SpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechAlternative;
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<SpeechResult>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

/** Records audio and transcribes speech using the browser's Speech Recognition API. */
export function useRecorder(language = "en") {
  const [status, setStatus] = useState<Status>("idle");
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const keep = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      keep.current = false;

      if (recognition.current) {
        try {
          recognition.current.abort();
        } catch {
          // Recognition may already be stopped.
        }
        recognition.current = null;
      }

      if (recorder.current?.state === "recording") {
        recorder.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    if (status !== "recording") return;

    const startedAt = Date.now();

    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);

      if (elapsed >= MAX_VOICE_SECONDS) {
        stop();
      }
    }, 250);

    return () => clearInterval(timer);
  }, [status]);

  async function start() {
    setError(false);
    setText("");
    setBlob(null);
    setSeconds(0);
    setStatus("asking");

    let stream: MediaStream | undefined;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const tracks = stream.getTracks();

      const release = () => {
        tracks.forEach((track) => track.stop());
      };

      if (!mounted.current) {
        release();
        return;
      }

      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((type) => MediaRecorder.isTypeSupported(type));

      const rec = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 24_000,
      });

      const chunks: Blob[] = [];

      rec.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      rec.onstop = () => {
        release();

        if (!mounted.current) return;

        if (keep.current && chunks.length) {
          setBlob(new Blob(chunks, { type: rec.mimeType }));
        }

        setStatus("idle");
      };

      keep.current = true;
      recorder.current = rec;

      // Start audio recording first.
      rec.start();
      setStatus("recording");

      // Start speech recognition independently.
      // If unsupported, audio recording still works.
      try {
        const speechWindow = window as SpeechRecognitionWindow;

        const SpeechRecognition =
          speechWindow.SpeechRecognition ||
          speechWindow.webkitSpeechRecognition;

        if (SpeechRecognition) {
          const speech = new SpeechRecognition();

          speech.lang = language;
          speech.continuous = true;
          speech.interimResults = true;

          speech.onresult = (event) => {
            let transcript = "";

            for (let i = 0; i < event.results.length; i++) {
              const result = event.results[i];

              if (result.isFinal && result.length > 0) {
                transcript += result[0].transcript;
              }
            }

            if (mounted.current) {
              setText(transcript.trim());
            }
          };

          speech.onerror = () => {
            // Transcription failure must not stop audio recording.
          };

          speech.onend = () => {
            // The recording remains available even if recognition ends.
            recognition.current = null;
          };

          recognition.current = speech;
          speech.start();
        }
      } catch {
        // Speech recognition may be unavailable or blocked.
        // Keep the audio recording active.
        recognition.current = null;
      }
    } catch {
      stream?.getTracks().forEach((track) => track.stop());

      if (mounted.current) {
        setError(true);
        setStatus("idle");
      }
    }
  }

  function stop() {
    if (recognition.current) {
      try {
        recognition.current.stop();
      } catch {
        // Recognition may already be stopped.
      }
    }

    if (recorder.current?.state === "recording") {
      recorder.current.stop();
    }
  }

  function discard() {
    keep.current = false;

    if (recognition.current) {
      try {
        recognition.current.abort();
      } catch {
        // Recognition may already be stopped.
      }

      recognition.current = null;
    }

    stop();

    setBlob(null);
    setText("");
    setSeconds(0);
  }

  return {
    status,
    seconds,
    blob,
    text,
    error,
    start,
    stop,
    discard,
  };
}

export function VoiceBar({
  rec,
  t,
  onSend,
}: {
  rec: ReturnType<typeof useRecorder>;
  t: T;
  onSend: (blob: Blob, text: string) => void;
}) {
  const time = `${Math.floor(rec.seconds / 60)}:${String(
    rec.seconds % 60
  ).padStart(2, "0")}`;

  return (
    <div className="composer">
      <button
        type="button"
        className="icon-btn danger"
        aria-label={t("delete")}
        onClick={rec.discard}
      >
        <Icon name="trash" size={22} />
      </button>

      {rec.blob ? (
        <VoicePlayer blob={rec.blob} label={t("voice")} />
      ) : (
        <div className="recording" role="timer">
          <i />
          {time}
        </div>
      )}

      {rec.blob ? (
        <button
          type="button"
          className="round"
          aria-label={t("send")}
          onClick={() => onSend(rec.blob!, rec.text)}
        >
          <Icon name="send" size={22} />
        </button>
      ) : (
        <button
          type="button"
          className="round stop"
          aria-label={t("stop")}
          onClick={rec.stop}
        >
          <Icon name="stop" size={24} />
        </button>
      )}
    </div>
  );
}

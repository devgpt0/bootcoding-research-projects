"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "@/lib/config";
import type { T } from "@/lib/i18n";
import Icon from "./Icon";

export function VoicePlayer({ blob, label }: { blob: Blob; label: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <audio ref={ref} className="player" controls aria-label={label} />;
}

type Status = "idle" | "asking" | "recording";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

/** Records a small voice note. 60 seconds is roughly 200 KB. */
export function useRecorder(locale: string, transcribe = true) {
  const [status, setStatus] = useState<Status>("idle");
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [transcript, setTranscript] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const finalTranscript = useRef("");
  const transcriptTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const keep = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      keep.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      recognition.current?.abort();
      clearTimeout(transcriptTimer.current);
    };
  }, []);

  useEffect(() => {
    if (status !== "recording") return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_VOICE_SECONDS) stop();
    }, 250);
    return () => clearInterval(timer);
  }, [status]);

  async function start() {
    setError(false);
    setSeconds(0);
    setBlob(null);
    setTranscript("");
    finalTranscript.current = "";
    setStatus("asking");
    let stream: MediaStream | undefined;
    try {
      // mediaDevices is undefined on plain http (except localhost), which lands in catch.
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tracks = stream.getTracks();
      const release = () => tracks.forEach((track) => track.stop());
      if (!mounted.current) return release();

      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = () => {
        release();
        if (!mounted.current) return;
        if (keep.current && chunks.length) setBlob(new Blob(chunks, { type: rec.mimeType }));
        setStatus("idle");
      };
      keep.current = true;
      recorder.current = rec;
      rec.start();
      setStatus("recording");

      const SpeechRecognition = transcribe
        ? (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition
        : undefined;
      if (SpeechRecognition) {
        try {
          const speech = new SpeechRecognition();
          speech.lang = locale;
          speech.continuous = true;
          speech.interimResults = true;
          speech.onresult = (event) => {
            let interim = "";
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
              const result = event.results[i];
              if (result.isFinal) finalTranscript.current += `${result[0].transcript} `;
              else interim += `${result[0].transcript} `;
            }
            if (mounted.current) setTranscript(`${finalTranscript.current}${interim}`.trim());
          };
          speech.onerror = () => {
            if (mounted.current) setTranscribing(false);
          };
          speech.onend = () => {
            clearTimeout(transcriptTimer.current);
            if (mounted.current) {
              setTranscript(finalTranscript.current.trim());
              setTranscribing(false);
            }
          };
          recognition.current = speech;
          speech.start();
          setTranscribing(true);
        } catch {
          recognition.current = null;
          setTranscribing(false);
        }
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
    if (recorder.current?.state === "recording") recorder.current.stop();
    if (recognition.current) {
      setTranscribing(true);
      try { recognition.current.stop(); } catch { setTranscribing(false); }
      clearTimeout(transcriptTimer.current);
      transcriptTimer.current = setTimeout(() => {
        recognition.current?.abort();
        if (mounted.current) {
          setTranscript(finalTranscript.current.trim());
          setTranscribing(false);
        }
        recognition.current = null;
      }, 2500);
    }
  }

  function discard() {
    keep.current = false;
    stop();
    recognition.current?.abort();
    recognition.current = null;
    clearTimeout(transcriptTimer.current);
    finalTranscript.current = "";
    setTranscript("");
    setTranscribing(false);
    setBlob(null);
  }

  return { status, seconds, blob, transcript, transcribing, error, start, stop, discard };
}

export function VoiceBar({ rec, t, onSend }: {
  rec: ReturnType<typeof useRecorder>;
  t: T;
  onSend: (blob: Blob, transcript: string, duration: number) => void;
}) {
  const time = `${Math.floor(rec.seconds / 60)}:${String(rec.seconds % 60).padStart(2, "0")}`;
  return (
    <div className="composer">
      <button type="button" className="icon-btn danger" aria-label={t("delete")} onClick={rec.discard}>
        <Icon name="trash" size={22} />
      </button>
      {rec.blob ? (
        <VoicePlayer blob={rec.blob} label={t("voice")} />
      ) : (
        <div className="recording" role="timer"><i />{time}</div>
      )}
      {rec.blob && rec.transcribing && <span className="transcribing" role="status">{t("transcribing")}</span>}
      {rec.blob ? (
        <button type="button" className="round" aria-label={t("send")} disabled={rec.transcribing}
          onClick={() => onSend(rec.blob!, rec.transcript.trim(), rec.seconds)}>
          <Icon name="send" size={22} />
        </button>
      ) : (
        <button type="button" className="round stop" aria-label={t("stop")} onClick={rec.stop}>
          <Icon name="stop" size={24} />
        </button>
      )}
    </div>
  );
}

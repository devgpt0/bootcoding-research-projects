"use client";

import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { VOICE_AGENT_URL } from "@/lib/config";
import type { T } from "@/lib/i18n";

type Language = "en" | "hi" | "mr";
type Status = "idle" | "connecting" | "listening" | "speaking" | "finishing" | "error";
type Props = { language: Language; role: string; question: string; t: T; onAnswer: (text: string) => void };
type VoiceSocket = Socket<any, any>;

export default function LiveVoice({ language, role, question, t, onAnswer }: Props) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [transcript, setTranscript] = useState("");
  const socketRef = useRef<VoiceSocket | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const muteRef = useRef<GainNode | null>(null);
  const playbackRef = useRef(new Set<AudioBufferSourceNode>());
  const nextPlaybackRef = useRef(0);
  const answerRef = useRef("");
  const onAnswerRef = useRef(onAnswer);
  const finishingRef = useRef(false);
  const intentionalRef = useRef(false);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { onAnswerRef.current = onAnswer; }, [onAnswer]);

  function clearPlayback() {
    for (const player of playbackRef.current) {
      try { player.stop(); } catch { /* It may already have ended. */ }
    }
    playbackRef.current.clear();
    nextPlaybackRef.current = contextRef.current?.currentTime ?? 0;
  }

  async function cleanup(stopRemote: boolean) {
    intentionalRef.current = true;
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    finishTimerRef.current = null;
    const socket = socketRef.current;
    if (stopRemote && socket?.connected) socket.emit("voice:stop");
    socketRef.current = null;
    stopCapture();
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== "closed") await context.close().catch(() => undefined);
    socket?.disconnect();
    playbackRef.current.clear();
  }

  function stopCapture() {
    try { sourceRef.current?.disconnect(); } catch { /* Already disconnected. */ }
    try { workletRef.current?.disconnect(); } catch { /* Already disconnected. */ }
    try { muteRef.current?.disconnect(); } catch { /* Already disconnected. */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    sourceRef.current = null;
    workletRef.current = null;
    muteRef.current = null;
    streamRef.current = null;
  }

  useEffect(() => () => { void cleanup(false); }, []);

  function appendTranscript(speaker: "candidate" | "agent", text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (speaker === "candidate") {
      answerRef.current = [answerRef.current, clean].filter(Boolean).join(" ").slice(0, 1000);
      setTranscript((current) => `${current}${current ? "\n" : ""}${t("liveVoiceYou")}: ${clean}`);
    } else {
      setTranscript((current) => `${current}${current ? "\n" : ""}Maaya: ${clean}`);
    }
  }

  async function playAudio(base64: string, mimeType: string) {
    const context = contextRef.current;
    if (!context || context.state === "closed") return;
    const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1] ?? 24000);
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    if (bytes.length < 2 || bytes.length % 2 !== 0 || rate <= 0) throw new Error("Invalid audio frame.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples = new Float32Array(bytes.length / 2);
    for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(index * 2, true) / 32768;
    const buffer = context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const player = context.createBufferSource();
    player.buffer = buffer;
    player.connect(context.destination);
    const begins = Math.max(context.currentTime + 0.025, nextPlaybackRef.current);
    nextPlaybackRef.current = begins + buffer.duration;
    playbackRef.current.add(player);
    player.onended = () => playbackRef.current.delete(player);
    player.start(begins);
  }

  async function startCapture(socket: VoiceSocket) {
    const context = contextRef.current;
    const stream = streamRef.current;
    if (!context || !stream) throw new Error("Microphone is not available.");
    const workletCode = `
      class CandidatePcmProcessor extends AudioWorkletProcessor {
        constructor() { super(); this.step = sampleRate / 16000; this.position = 0; this.batch = []; }
        process(inputs) {
          const channel = inputs[0] && inputs[0][0];
          if (!channel) return true;
          while (this.position + this.step <= channel.length) {
            const end = this.position + this.step;
            let cursor = this.position;
            let total = 0;
            while (cursor < end) {
              const index = Math.floor(cursor);
              const span = Math.min(end, index + 1) - cursor;
              total += channel[index] * span;
              cursor += span;
            }
            const value = total / this.step;
            const limited = Math.max(-1, Math.min(1, value));
            this.batch.push(limited < 0 ? limited * 32768 : limited * 32767);
            this.position = end;
          }
          this.position -= channel.length;
          if (this.batch.length >= 1024) {
            const pcm = new Int16Array(this.batch.splice(0, 1024));
            this.port.postMessage(pcm.buffer, [pcm.buffer]);
          }
          return true;
        }
      }
      registerProcessor("candidate-pcm-processor", CandidatePcmProcessor);
    `;
    const workletUrl = URL.createObjectURL(new Blob([workletCode], { type: "text/javascript" }));
    try { await context.audioWorklet.addModule(workletUrl); }
    finally { URL.revokeObjectURL(workletUrl); }

    const source = context.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(context, "candidate-pcm-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    const mute = context.createGain();
    mute.gain.value = 0;
    worklet.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (!socket.connected || finishingRef.current) return;
      const bytes = new Uint8Array(data);
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      socket.emit("voice:audio", { audio: btoa(binary) });
    };
    source.connect(worklet);
    worklet.connect(mute);
    mute.connect(context.destination);
    sourceRef.current = source;
    workletRef.current = worklet;
    muteRef.current = mute;
  }

  async function start() {
    let requestingMicrophone = false;
    setError("");
    setTranscript("");
    answerRef.current = "";
    finishingRef.current = false;
    intentionalRef.current = false;
    setStatus("connecting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("microphone");
      const context = new AudioContext();
      contextRef.current = context;
      await context.resume();
      const socket = io(`${VOICE_AGENT_URL.replace(/\/+$/, "")}/voice-agent`, {
        autoConnect: false,
        reconnection: false,
        transports: ["websocket", "polling"],
      }) as VoiceSocket;
      socketRef.current = socket;
      const connection = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("connection")), 15000);
        const fail = () => { clearTimeout(timer); reject(new Error("connection")); };
        socket.once("connect_error", fail);
        socket.once("disconnect", fail);
        socket.once("voice:error", fail);
        socket.once("connect", () => socket.emit("voice:start", { role, language, question }));
        socket.once("voice:started", () => { clearTimeout(timer); resolve(); });
      });
      socket.on("voice:audio-response", ({ mimeType, data }: { mimeType: string; data: string }) => {
        void playAudio(data, mimeType).catch(() => {
          setError(t("liveVoiceError"));
          setStatus("error");
          void cleanup(true);
        });
      });
      socket.on("voice:transcript", ({ speaker, text }: { speaker: "candidate" | "agent"; text: string }) => appendTranscript(speaker, text));
      socket.on("voice:state", ({ state }: { state: string }) => {
        if (state === "interrupted") clearPlayback();
        setStatus(state === "speaking" ? "speaking" : "listening");
      });
      socket.on("voice:error", () => {
        if (socket.connected) {
          setError(t("liveVoiceError"));
          setStatus("error");
          void cleanup(true);
        }
      });
      socket.on("voice:stopped", () => {
        if (finishingRef.current) void finishAndUseTranscript();
        else if (!intentionalRef.current) {
          setError(t("liveVoiceError"));
          setStatus("error");
          void cleanup(false);
        }
      });
      socket.on("disconnect", () => {
        if (!intentionalRef.current) {
          setError(t("liveVoiceError"));
          setStatus("error");
          void cleanup(false);
        }
      });
      socket.connect();
      await connection;
      requestingMicrophone = true;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      requestingMicrophone = false;
      streamRef.current = stream;
      await startCapture(socket);
      setStatus("listening");
    } catch (cause) {
      const isMicrophoneError = requestingMicrophone || (cause instanceof Error && cause.message === "microphone");
      setError(isMicrophoneError ? t("micError") : t("liveVoiceError"));
      setStatus("error");
      await cleanup(true);
    }
  }

  async function finishAndUseTranscript() {
    if (!finishingRef.current) return;
    finishingRef.current = false;
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    finishTimerRef.current = null;
    const answer = answerRef.current.trim();
    await cleanup(false);
    if (answer.length >= 2) onAnswerRef.current(answer);
    else {
      setError(t("liveVoiceNoTranscript"));
      setStatus("error");
    }
  }

  function finish() {
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError(t("liveVoiceError"));
      setStatus("error");
      void cleanup(false);
      return;
    }
    finishingRef.current = true;
    setStatus("finishing");
    stopCapture();
    socket.emit("voice:stop");
    finishTimerRef.current = setTimeout(() => { void finishAndUseTranscript(); }, 1500);
  }

  const message = status === "connecting" ? t("liveVoiceConnecting")
    : status === "speaking" ? t("liveVoiceSpeaking")
    : status === "finishing" ? t("liveVoiceFinishing")
    : status === "listening" ? t("liveVoiceListening")
    : "";

  return (
    <section className="live-voice" aria-label={t("liveVoiceStart")}>
      <button type="button" className="primary" disabled={status === "connecting" || status === "finishing"}
        onClick={status === "listening" || status === "speaking" ? finish : start}>
        {status === "listening" || status === "speaking" || status === "finishing" ? t("liveVoiceStop") : t("liveVoiceStart")}
      </button>
      {message && <p className="live-voice-status" role="status" aria-live="polite">{message}</p>}
      {transcript && <details className="live-voice-transcript"><summary>{t("liveVoiceTranscript")}</summary><p>{transcript}</p></details>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

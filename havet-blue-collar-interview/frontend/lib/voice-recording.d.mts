export type VoiceState = "permission" | "idle" | "requesting" | "recording" | "transcribing" | "confirm" | "error";
export type VoiceEvent = "REQUEST" | "ALLOWED" | "READY" | "FAIL" | "CANCEL" | "STOP" | "CONFIRM" | "QUIET";
export function transitionVoiceState(state: VoiceState, event: VoiceEvent): VoiceState;
export function byteTimeDomainRms(samples: ArrayLike<number>): number;
export function createSilenceDetector(options?: {
  silenceMs?: number;
  noSpeechMs?: number;
  maxDurationMs?: number;
  calibrationMs?: number;
  noisyFloor?: number;
  minimumSpeechLevel?: number;
}): {
  update(level: number, now: number): {
    action: "continue" | "stop" | "quiet";
    reason?: "limit" | "silence" | "noisy" | "no-speech";
    speechDetected?: boolean;
    ambientLevel?: number;
  };
};

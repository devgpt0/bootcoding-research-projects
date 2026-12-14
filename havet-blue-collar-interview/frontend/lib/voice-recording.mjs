export const VOICE_STATES = Object.freeze([
  "permission",
  "idle",
  "requesting",
  "recording",
  "transcribing",
  "confirm",
  "error",
]);

const transitions = {
  permission: { REQUEST: "requesting" },
  idle: { REQUEST: "requesting", CANCEL: "permission" },
  requesting: { ALLOWED: "idle", READY: "recording", FAIL: "error", CANCEL: "permission" },
  recording: { STOP: "transcribing", CONFIRM: "confirm", QUIET: "error", FAIL: "error", CANCEL: "permission" },
  transcribing: { CONFIRM: "confirm", FAIL: "confirm", CANCEL: "permission" },
  confirm: { REQUEST: "requesting", CANCEL: "permission" },
  error: { REQUEST: "requesting", CANCEL: "permission" },
};

export function transitionVoiceState(state, event) {
  return transitions[state]?.[event] ?? state;
}

/** Tracks mic RMS levels; the stream stays in the browser and is never uploaded here. */
export function createSilenceDetector({
  silenceMs = 2_000,
  noSpeechMs = 8_000,
  maxDurationMs = 30_000,
  calibrationMs = 500,
  noisyFloor = 0.12,
  minimumSpeechLevel = 0.035,
} = {}) {
  let startedAt = null;
  let ambientTotal = 0;
  let ambientSamples = 0;
  let ambientLevel = 0;
  let speechStartedAt = null;
  let lastSpeechAt = null;

  return {
    update(level, now) {
      if (startedAt === null) startedAt = now;
      const elapsed = now - startedAt;

      if (elapsed >= maxDurationMs) return { action: "stop", reason: "limit" };

      if (elapsed <= calibrationMs) {
        ambientTotal += Math.max(0, level);
        ambientSamples += 1;
        ambientLevel = ambientTotal / ambientSamples;
        return { action: "continue", speechDetected: false, ambientLevel };
      }

      const threshold = Math.max(minimumSpeechLevel, ambientLevel * 1.8);
      const speechLike = level >= threshold && (!ambientLevel || level >= ambientLevel * 1.8);

      if (speechLike) {
        speechStartedAt ??= now;
        lastSpeechAt = now;
      }

      if (speechStartedAt === null) {
        if (elapsed >= noSpeechMs) {
          return { action: "quiet", reason: ambientLevel >= noisyFloor ? "noisy" : "no-speech", ambientLevel };
        }
        return { action: "continue", speechDetected: false, ambientLevel };
      }

      if (lastSpeechAt !== null && now - lastSpeechAt >= silenceMs) {
        return { action: "stop", reason: "silence", speechDetected: true, ambientLevel };
      }

      return { action: "continue", speechDetected: true, ambientLevel };
    },
  };
}

/** RMS for Web Audio's unsigned 8-bit time-domain samples. */
export function byteTimeDomainRms(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) {
    const normalized = (sample - 128) / 128;
    sum += normalized * normalized;
  }
  return Math.sqrt(sum / samples.length);
}

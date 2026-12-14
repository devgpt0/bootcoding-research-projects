import test from "node:test";
import assert from "node:assert/strict";
import { byteTimeDomainRms, createSilenceDetector, transitionVoiceState } from "../lib/voice-recording.mjs";

test("voice state machine follows permission, record, confirm, and retry flow", () => {
  let state = "permission";
  state = transitionVoiceState(state, "REQUEST");
  assert.equal(state, "requesting");
  state = transitionVoiceState(state, "ALLOWED");
  assert.equal(state, "idle");
  state = transitionVoiceState(state, "REQUEST");
  assert.equal(state, "requesting");
  state = transitionVoiceState(state, "READY");
  assert.equal(state, "recording");
  state = transitionVoiceState(state, "STOP");
  assert.equal(state, "transcribing");
  state = transitionVoiceState(state, "CONFIRM");
  assert.equal(state, "confirm");
  state = transitionVoiceState(state, "REQUEST");
  assert.equal(state, "requesting");
});

test("permission failures enter retryable error", () => {
  let state = transitionVoiceState("permission", "REQUEST");
  state = transitionVoiceState(state, "FAIL");
  assert.equal(state, "error");
  assert.equal(transitionVoiceState(state, "REQUEST"), "requesting");
});

test("silence detector stops two seconds after detected speech goes quiet", () => {
  const detector = createSilenceDetector({ calibrationMs: 0 });
  detector.update(0, 0);
  assert.equal(detector.update(0.08, 10).action, "continue");
  assert.equal(detector.update(0, 1_000).action, "continue");
  assert.deepEqual(detector.update(0, 2_010), {
    action: "stop", reason: "silence", speechDetected: true, ambientLevel: 0,
  });
});

test("silence detector reports no speech at the configured timeout", () => {
  const detector = createSilenceDetector({ calibrationMs: 0, noSpeechMs: 100 });
  detector.update(0, 0);
  assert.equal(detector.update(0, 50).action, "continue");
  assert.deepEqual(detector.update(0, 100), { action: "quiet", reason: "no-speech", ambientLevel: 0 });
});

test("silence detector flags a noisy environment before speech is detected", () => {
  const detector = createSilenceDetector({ calibrationMs: 10, noSpeechMs: 100, noisyFloor: 0.12 });
  detector.update(0.2, 0);
  detector.update(0.2, 10);
  assert.deepEqual(detector.update(0.2, 100), { action: "quiet", reason: "noisy", ambientLevel: 0.2 });
});

test("silence detector enforces the recording duration cap", () => {
  const detector = createSilenceDetector({ calibrationMs: 0, maxDurationMs: 50 });
  detector.update(0, 0);
  detector.update(0.08, 10);
  assert.deepEqual(detector.update(0.08, 50), { action: "stop", reason: "limit" });
});

test("RMS helper distinguishes silence from sound", () => {
  assert.equal(byteTimeDomainRms(new Uint8Array([128, 128, 128])), 0);
  assert.ok(byteTimeDomainRms(new Uint8Array([0, 255, 0, 255])) > 0.9);
});

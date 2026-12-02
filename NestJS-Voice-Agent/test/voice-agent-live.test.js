const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ConfigService } = require('@nestjs/config');
const { GeminiLiveService } = require('../dist/ai/gemini-live.service');
const { PromptBuilderService } = require('../dist/ai/prompt-builder.service');

const assessment = {
  role: 'Picker & Packer',
  language: 'en',
  question: 'You find a damaged item. What would you do?',
};

function makeHarness(apiKey = 'test-key') {
  const config = new ConfigService({ ai: { apiKey, liveModel: 'gemini-3.8-live' } });
  const prompts = new PromptBuilderService(config);
  const sessions = new Map();
  const factory = () => ({
    live: {
      connect: async (params) => {
        const session = {
          setupComplete: { sessionId: `remote-${sessions.size + 1}` },
          sentAudio: [],
          sentContent: [],
          closed: false,
          sendRealtimeInput(input) { this.sentAudio.push(input); },
          sendClientContent(input) { this.sentContent.push(input); },
          close() { this.closed = true; params.callbacks.onclose?.({}); },
        };
        sessions.set(params.model + ':' + sessions.size, { session, params });
        return session;
      },
    },
  });
  const service = new GeminiLiveService(config, prompts, factory);
  return { service, sessions };
}

function events() {
  return { onAudio() {}, onTranscript() {}, onState() {}, onClosed() {}, onError() {} };
}

test('rejects Live session starts when the server API key is missing', async () => {
  const { service } = makeHarness('');
  await assert.rejects(service.start('socket-a', assessment, events()), /Gemini API key is missing/);
  assert.equal(service.activeSessionCount, 0);
});

test('builds Live instructions for the selected final assessment question and language', () => {
  const { ConfigService } = require('@nestjs/config');
  const config = new ConfigService({ ai: {} });
  const prompt = new PromptBuilderService(config).buildLive({
    role: 'Picker & Packer',
    language: 'mr',
    question: 'नुकसान झालेली वस्तू आढळल्यास काय कराल?',
  });
  assert.match(prompt, /final practical question/i);
  assert.match(prompt, /Hindi, and Marathi/);
  assert.match(prompt, /Selected language: Marathi/);
  assert.match(prompt, /नुकसान झालेली वस्तू/);
  assert.doesNotMatch(prompt, /ask about availability/);
});

test('isolates audio and cleanup between concurrent client sessions', async () => {
  const { service, sessions } = makeHarness();
  await Promise.all([
    service.start('socket-a', assessment, events()),
    service.start('socket-b', { ...assessment, role: 'Warehouse associate' }, events()),
  ]);
  assert.equal(service.activeSessionCount, 2);
  service.sendAudio('socket-a', Buffer.from([1, 0, 2, 0]).toString('base64'));
  const entries = [...sessions.values()];
  assert.equal(entries[0].session.sentAudio.length, 1);
  assert.equal(entries[1].session.sentAudio.length, 0);
  assert.equal(entries[0].session.sentAudio[0].audio.mimeType, 'audio/pcm;rate=16000');
  service.stop('socket-a');
  assert.equal(entries[0].session.closed, true);
  assert.equal(entries[1].session.closed, false);
  assert.equal(service.activeSessionCount, 1);
  service.stop('socket-b');
  assert.equal(service.activeSessionCount, 0);
});

test('rejects audio before start and malformed PCM payloads', async () => {
  const { service } = makeHarness();
  assert.throws(() => service.sendAudio('socket-a', 'AA=='), /Start a voice conversation/);
  await service.start('socket-a', assessment, events());
  assert.throws(() => service.sendAudio('socket-a', 'not-base64!'), /valid base64/);
  assert.throws(() => service.sendAudio('socket-a', Buffer.from([1]).toString('base64')), /frame size is invalid/);
  service.stop('socket-a');
});

test('handles unexpected upstream close and permits a fresh session', async () => {
  const { service, sessions } = makeHarness();
  const lifecycle = events();
  let closes = 0;
  lifecycle.onClosed = () => closes++;
  await service.start('socket-a', assessment, lifecycle);
  const session = [...sessions.values()][0].session;
  const params = [...sessions.values()][0].params;
  params.callbacks.onclose({});
  assert.equal(closes, 1);
  assert.equal(service.activeSessionCount, 0);
  await service.start('socket-a', assessment, lifecycle);
  assert.equal(service.activeSessionCount, 1);
  service.stop('socket-a');
  assert.equal(session.closed, false);
});
const { VoiceAgentGateway } = require('../dist/voice-agent/voice-agent.gateway');

test('maps gateway start, audio, stop, and disconnect to the client session', async () => {
  const calls = [];
  let callbacks;
  const live = {
  async start(clientId, context, events) { calls.push(['start', clientId, context]); callbacks = events; return 'gemini-session'; },
    sendAudio(clientId, audio) { calls.push(['audio', clientId, audio]); },
    stop(clientId) { calls.push(['stop', clientId]); },
  };
  const gateway = new VoiceAgentGateway(live);
  const events = [];
  const client = { id: 'socket-a', emit: (event, data) => events.push([event, data]) };

  await gateway.start(client, { role: 'Picker & Packer', language: 'mr', question: 'नुकसान झालेली वस्तू आढळल्यास काय कराल?' });
  gateway.receiveAudio(client, { audio: 'AA==' });
  callbacks.onAudio('audio/pcm;rate=24000', 'AAAA');
  gateway.stop(client);
  gateway.handleDisconnect(client);

  assert.deepEqual(calls, [
    ['start', 'socket-a', { role: 'Picker & Packer', language: 'mr', question: 'नुकसान झालेली वस्तू आढळल्यास काय कराल?' }],
    ['audio', 'socket-a', 'AA=='],
    ['stop', 'socket-a'],
    ['stop', 'socket-a'],
  ]);
  assert.equal(events[0][0], 'voice:started');
  assert.equal(events[1][0], 'voice:audio-response');
  assert.equal(events[2][0], 'voice:stopped');
});

test('rejects unsupported live languages before creating a Gemini session', async () => {
  let starts = 0;
  const gateway = new VoiceAgentGateway({
    async start() { starts++; },
    sendAudio() {},
    stop() {},
  });
  const emitted = [];
  const client = { id: 'socket-b', emit: (event, data) => emitted.push([event, data]) };
  await gateway.start(client, { language: 'bn' });
  assert.equal(starts, 0);
  assert.equal(emitted[0][0], 'voice:error');
  assert.match(emitted[0][1].message, /English, Hindi, and Marathi/);
});
test('cleans up the replacement session after an unexpected close', async (t) => {
  const { service, sessions } = makeHarness();
  const lifecycle = events();
  let closes = 0;
  lifecycle.onClosed = () => closes++;
  await service.start('socket-a', assessment, lifecycle);
  const first = [...sessions.values()][0];
  first.params.callbacks.onclose({});
  assert.equal(closes, 1);
  assert.equal(service.activeSessionCount, 0);
  await service.start('socket-a', assessment, lifecycle);
  const replacement = [...sessions.values()][1].session;
  assert.equal(service.activeSessionCount, 1);
  service.stop('socket-a');
  assert.equal(first.session.closed, false);
  assert.equal(replacement.closed, true);
});

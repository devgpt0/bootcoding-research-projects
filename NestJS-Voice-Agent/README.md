# NestJS AI Voice Assessment Agent

A multilingual real-time voice response service built with **NestJS, Socket.IO, and Google Gemini Live API**. It connects to the Picker & Packer prototype's final damaged-item assessment question; it does not replace the prototype's scripted assessment or scoring.

## Tech stack

- NestJS + TypeScript
- Google Gemini Live API
- Socket.IO
- Web Audio API

## Requirements

- Node.js 22+
- npm 10+
- Gemini API key with Live API access

## Install and configure

```bash
cd /c/bootcoding-research-projects/NestJS-Voice-Agent
npm install
[ -f .env ] || cp .env.example .env
```

Set `AI_API_KEY` in `.env`. Keep it on the backend and never put it in frontend environment variables. `GEMINI_LIVE_MODEL` defaults to `gemini-3.8-live`; `VOICE_AGENT_CORS_ORIGIN` should list the trusted frontend origin(s).

## Run both projects locally

In Terminal 1, start NestJS on port 3001 (the Next.js prototype uses port 3000):

```bash
cd /c/bootcoding-research-projects/NestJS-Voice-Agent
PORT=3001 npm run start:dev
```

The API health check is `http://localhost:3001/api/health`.

In Terminal 2, start the Next.js prototype:

```bash
cd /c/bootcoding-research-projects/hiring-prototype
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. At the final damaged-item question, choose live voice, answer in English, Hindi, or Marathi, then finish to place the candidate transcript in that question's existing answer field. Typed and one-shot recording options remain available. The API key is never sent to the browser.

## Standalone voice tester

For backend-only audio checks, run a second backend terminal command:

```bash
cd /c/bootcoding-research-projects/NestJS-Voice-Agent
python -m http.server 5500 --directory tools/voice-test
```

Open `http://localhost:5500`. The browser uses 16 kHz signed PCM input and plays 24 kHz signed PCM output. Microphone access requires localhost or HTTPS.

## Build and tests

```bash
cd /c/bootcoding-research-projects/NestJS-Voice-Agent
npm run build
npm test
```

Automated tests cover client-isolated sessions, lifecycle cleanup, audio validation, missing keys, and the final-assessment prompt. Real Gemini audio requires a valid server key and microphone access.

The existing REST health, capabilities, and text-chat endpoints remain available. Each Socket.IO client has its own Gemini Live session. No audio or transcript is logged by the voice session service.

# NestJS AI Voice Interview Agent

A multilingual AI voice interview agent built with **NestJS, Socket.IO, and Google Gemini Live API**.

The agent conducts real-time voice interviews and supports English, Hindi, and Marathi.

## Tech Stack

- NestJS + TypeScript
- Google Gemini Live API
- Socket.IO
- Web Audio API
- Python HTTP Server (browser tester)

## Prerequisites

- Node.js 22+
- npm 10+
- Python 3+
- Gemini API key with Live API access

## 1. Clone and Install

```bash
git clone <YOUR_REPOSITORY_URL>
cd NestJS-Voice-Agent
npm install
```

## 2. Configure Environment

Create your `.env` file:

```bash
cp .env.example .env
```

Add your Gemini API key to `.env`:

```env
AI_PROVIDER=gemini
AI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_LIVE_MODEL=gemini-3.8-live
```

Keep your API key private. Never commit `.env` to GitHub.

## 3. Start the Backend

Open **Terminal 1**:

```bash
npm run start:dev
```

Backend URL: `http://localhost:3000`

Health check: `http://localhost:3000/api/health`

## 4. Start the Voice Tester

Open **Terminal 2** in the project directory:

```bash
python -m http.server 5500 --directory tools/voice-test
```

Open your browser:

**http://localhost:5500**

1. Allow microphone access.
2. Enter a job role, if required.
3. Click **Start conversation**.
4. Speak with the AI interviewer.
5. Click **Stop conversation** to end the interview.

**Important:** Keep both terminals running while testing.

## 5. Build and Test

Build:

```bash
npm run build
```

Run tests:

```bash
npm test
```

## Project Structure

| Module | Responsibility |
|---|---|
| Voice Agent | REST APIs and Socket.IO |
| AI | Gemini Live integration |
| Qualification | Candidate qualification |
| Skill Verification | Role-specific verification |
| Speech | STT/TTS boundaries |
| Language | Language management |
| Telephony | Future telephony integration |
| Config | Environment configuration |

## Notes

- Each Socket.IO client gets an independent Gemini Live session.
- Audio input: 16 kHz PCM.
- Audio output: 24 kHz PCM.
- The API key stays on the backend.
- The browser tester is for local development.
- Actual Gemini voice testing requires a valid API key and browser microphone access.


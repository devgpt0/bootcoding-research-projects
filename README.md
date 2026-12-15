# Havet Blue Collar Interview

This repository contains the Havet blue-collar voice interview application.

## Project structure

```text
havet-blue-collar-interview/
├── frontend/                 # Next.js interview application
└── whatsapp_backend/nestjs/  # NestJS API, WhatsApp flow, and storage
```

## Prerequisites

- Node.js 20 or later
- npm
- A running NestJS backend
- Optional Meta WhatsApp Cloud API credentials
- Optional Sarvam credentials for speech-to-text and text-to-speech
- Optional PostgreSQL database for Prisma migrations

## Environment setup

The frontend and backend use separate environment files:

```bash
cp havet-blue-collar-interview/frontend/.env.example havet-blue-collar-interview/frontend/.env
cp havet-blue-collar-interview/whatsapp_backend/.env.example havet-blue-collar-interview/whatsapp_backend/.env
```

Example frontend settings:

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
SARVAM_API_KEY=your-sarvam-api-key
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_STT_MODEL=saaras:v4
```

Do not commit real `.env` files or credentials.

## Run locally

Start the NestJS backend:

```bash
cd havet-blue-collar-interview/whatsapp_backend/nestjs
npm install
npm run dev
```

In a second terminal, start the frontend:

```bash
cd havet-blue-collar-interview/frontend
npm install
npm run dev
```

Open:

- Frontend: http://localhost:3010
- Backend: http://localhost:8000

## Candidate interview flow

1. The candidate selects a role and enters the interview.
2. The candidate enters an international phone number.
3. The frontend sends `POST /candidate-flow/start` with the phone number, company, and role.
4. NestJS generates a six-digit OTP and sends it through the Meta WhatsApp Cloud API.
5. The candidate enters the OTP in the frontend.
6. The frontend sends `POST /candidate-flow/verify`.
7. After verification, NestJS creates a session token and the browser continues the interview.
8. The candidate selects a language, reviews the job, and gives consent.
9. The candidate completes camera, voice, and interview checks.
10. Answers and voice recordings are submitted to the application.
11. The interview is marked completed or declined.

## Frontend features

- Next.js App Router
- Browser camera verification
- MediaPipe face-landmarker checks
- Voice recording and playback
- Localized languages
- Role-specific interview questions
- WhatsApp OTP entry
- Consent and permission checks
- Voice-agent assessment links
- Interview submission

## Frontend routes

- `/` — interview entry page
- `/voice-agent` — voice-agent entry flow
- `/voice-agent/[code]` — assessment identified by a session code

## Backend API routes

- `POST /candidate-flow/start` — start the candidate flow and send OTP
- `POST /candidate-flow/verify` — verify OTP
- `GET /candidate-flow/session` — retrieve candidate session status
- `POST /candidate-flow/language` — save language preference
- `POST /candidate-flow/interest` — accept or decline the interview
- `POST /candidate-flow/consent` — record assessment consent
- `GET /candidate-flow/questions` — return interview questions
- `POST /candidate-flow/submit` — submit assessment answers
- `GET /candidate-flow/assessment/:code` — load a linked assessment
- `POST /candidate-flow/assessment/:code/answer` — save an assessment answer
- `POST /candidate-flow/assessment/:code/submit` — submit a linked assessment
- `POST /api/tts` or `POST /tts` — synthesize text to speech
- `POST /api/applications` — submit application metadata and voice recordings
- `POST /api/stt` — transcribe recorded voice

## Storage

Candidate-flow sessions are currently stored in SQLite using `better-sqlite3`. The default database file is `havet-blue-collar-interview/whatsapp_backend/nestjs/candidates-nest.db`, unless `DATABASE_PATH` is configured.

Prisma/PostgreSQL configuration and migrations are also included. Keep the Prisma schema synchronized with the application models before using PostgreSQL as the production storage source.

Do not commit:

- Real `.env` files
- WhatsApp, OTP, database, or Sarvam secrets
- `node_modules/`
- `.next/`
- `dist/`
- `generated/`
- SQLite database files
- Candidate recordings or application-data directories

## Useful commands

```bash
npm run dev
npm run build
npm start
```

Backend Prisma commands:

```bash
cd havet-blue-collar-interview/whatsapp_backend/nestjs
npm run prisma:generate
npm run prisma:validate
npm run prisma:migrate:dev
npm run prisma:migrate:deploy
```

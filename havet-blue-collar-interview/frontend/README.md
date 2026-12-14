# Havet Blue Collar Interview — Frontend

This is the Next.js frontend for the Havet blue-collar voice interview product.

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
- Optional Meta WhatsApp Cloud API credentials for real OTP and invitation messages
- Optional Sarvam credentials for speech-to-text and text-to-speech
- Optional PostgreSQL database for Prisma migrations

## Environment setup

The frontend and backend use separate environment files.

```bash
cp frontend/.env.example frontend/.env
cp whatsapp_backend/.env.example whatsapp_backend/.env
```

In `frontend/.env`:

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
SARVAM_API_KEY=your-sarvam-api-key
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_STT_MODEL=saaras:v4
```

Sarvam API keys are server-side settings. Do not place real secrets in files committed to Git.

For a real WhatsApp deployment, configure Meta credentials and templates in `whatsapp_backend/.env`:

```env
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_API_VERSION=v27.0
WHATSAPP_OTP_TEMPLATE=verification_code
WHATSAPP_INVITE_BUTTON_TEMPLATE=candidate_invite
ASSESSMENT_BASE_URL=http://127.0.0.1:3010/voice-agent
FRONTEND_URL=http://127.0.0.1:3010
PORT=8000
OTP_HASH_SECRET=replace-with-a-long-random-secret
WHATSAPP_DEMO_OTP=true
```

Do not commit the real `.env` files.

## Run locally

Start the NestJS backend:

```bash
cd whatsapp_backend/nestjs
npm install
npm run dev
```

In a second terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open:

- Frontend: http://localhost:3010
- Backend: http://localhost:8000

The frontend uses `NEXT_PUBLIC_API_URL` for candidate flow and interview API calls.

## Candidate interview flow

1. The candidate selects a role and opens the interview entry screen.
2. The candidate enters an international phone number.
3. The frontend calls `POST /candidate-flow/start` with the phone number, company, and role.
4. The backend generates a six-digit OTP, hashes it with the configured OTP secret, and sends it through the WhatsApp Cloud API.
5. The candidate enters the OTP in the frontend.
6. The frontend calls `POST /candidate-flow/verify`.
7. After successful verification, the backend creates a session token and the interview continues in the browser.
8. The candidate selects a language, reviews the job, gives consent, and starts the voice interview.
9. Interview answers and voice recordings are collected by the frontend.
10. The backend returns interview questions and accepts the final candidate submission.
11. The application displays the completed or declined status.

## Voice and assessment features

The frontend supports:

- Browser camera verification
- MediaPipe face-landmarker checks
- Browser voice recording
- Server-side STT through the Next.js `/api/stt` route and Sarvam
- Language selection and localized interview prompts
- Role-specific interview questions
- Consent and camera-permission steps
- Voice-agent assessment links
- Interview answer and transcript submission

## Main frontend routes

- `/` — interview entry page
- `/voice-agent` — voice-agent entry flow
- `/voice-agent/[code]` — assessment identified by a session code

## Backend integration routes

- `POST /candidate-flow/start` — start a candidate flow and send OTP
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
- `POST /api/applications` — submit application metadata and uploaded voice recordings
- `POST /api/stt` — transcribe recorded voice through the Next.js API route

## Storage behavior

Candidate-flow sessions are currently stored in SQLite by `better-sqlite3`. When the NestJS process is started from `whatsapp_backend/nestjs`, the default database file is `whatsapp_backend/nestjs/candidates-nest.db`, unless `DATABASE_PATH` is set.

The repository also contains Prisma/PostgreSQL configuration and migrations. That integration is prepared for PostgreSQL storage, but `prisma/schema.prisma` must be kept in sync with the application models before it replaces or supplements SQLite for production storage.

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

For backend Prisma commands:

```bash
cd whatsapp_backend/nestjs
npm run prisma:generate
npm run prisma:validate
npm run prisma:migrate:dev
npm run prisma:migrate:deploy
```

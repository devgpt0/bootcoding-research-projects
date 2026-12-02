# Candidate WhatsApp assessment: Next.js + NestJS + Meta Cloud API

The candidate experience is the Next.js app in `frontend/whatsapp-web`. The API is NestJS in `backend/nestjs`. Candidate OTP generation and verification run in NestJS; Meta WhatsApp Cloud API sends the OTP using an approved Authentication template.

## Meta setup

1. Create a Meta developer app and add the WhatsApp product.
2. In WhatsApp ? API Setup, copy the temporary access token and the **Phone number ID** (not the displayed phone number) into `backend/nestjs/.env` using `.env.example`.
3. Add and verify your own WhatsApp number as a test recipient in the Meta setup.
4. Use an approved Authentication template (default name `verification_code`, language `en_US`) for the OTP. Meta's authentication template needs an OTP body parameter and copy-code button.
5. For assessment-link delivery, create/approve a Utility template named `candidate_assessment` with body variables `{{1}}` (candidate name) and `{{2}}` (assessment link).

The Meta test number is for development and only sends to added/verified test recipients. Real business messaging is subject to Meta approval and current pricing/policies. Real WhatsApp delivery cannot work until the Meta values and approved templates are configured. The candidate web flow/UI can still be viewed without credentials; OTP send will report that credentials need configuring.

## Run on Windows

Install backend packages once:

```powershell
cd backend/nestjs
Copy-Item .env.example .env
npm install
```

Fill in `backend/nestjs/.env`, then run NestJS in Terminal 1:

```powershell
cd backend/nestjs
npm run dev
```

Run Next.js in Terminal 2:

```powershell
cd frontend/whatsapp-web
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open `http://127.0.0.1:3000`. API health check: `http://127.0.0.1:8000`. NestJS stores candidate flows in `backend/nestjs/candidates-nest.db`.

## Flow/API

- `POST /candidate-flow/start`: generate and send OTP via Meta.
- `POST /candidate-flow/verify`: verify OTP, issue bearer session token.
- `POST /candidate-flow/language`, `/interest`, `/consent`; `GET /candidate-flow/session`, `/questions`; `POST /candidate-flow/submit`.
- `POST /send-whatsapp`: send a text message via Cloud API.

The five Picker & Packer questions are demo content. Replace with approved assessment questions before production use.

 http://127.0.0.1:3000 - frontend
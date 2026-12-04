# Candidate WhatsApp assessment: Next.js + NestJS + Meta Cloud API

The candidate experience is the Next.js app in `havet-Frontend`. The API used by the run instructions below is NestJS in `backend/nestjs`. A copy of the NestJS backend source is also present at `havet-Frontend/whatsapp_backend/nestjs`; it is backend code, not frontend code, and is excluded from the frontend TypeScript project. Candidate OTP generation and verification run in NestJS; Meta WhatsApp Cloud API sends the OTP using an approved Authentication template.

## Meta setup

1. Create a Meta developer app and add the WhatsApp product.
2. In WhatsApp > API Setup, copy the temporary access token and the **Phone number ID** (not the displayed phone number) into `backend/nestjs/.env` using `.env.example`.
3. Add and verify your own WhatsApp number as a test recipient in the Meta setup.
4. Use an approved Authentication template (default name `verification_code`, language `en_US`) for the OTP. Meta's authentication template needs an OTP body parameter and copy-code button.
5. For the invitation, use the active Utility template `candidate_invite` with body variables `{{1}}` (candidate name) and `{{2}}` (company name), plus the configured quick-reply buttons. After the candidate chooses “Yes, I'm Interested,” NestJS sends the assessment link as a text message.

The Meta test number is for development and only sends to added/verified test recipients. Real business messaging is subject to Meta approval and current pricing/policies. Real WhatsApp delivery cannot work until the Meta values and approved templates are configured. The candidate web flow/UI can still be viewed without credentials; OTP send will report that credentials need configuring.

## Run on Windows

Install dependencies once with `npm install` in both `backend\nestjs` and `havet-Frontend`. Configure the existing backend `.env` files and `havet-Frontend\.env.local`; do not overwrite files that already contain your credentials.

Open three PowerShell terminals:

### Terminal 1 — NestJS backend

```
Set-Location 'C:\Users\RIYA\Desktop\whatsapp\bootcoding-research-projects\backend\nestjs'
npm run dev
```

NestJS listens on `http://127.0.0.1:8000`.

### Terminal 2 — Next.js frontend

```
Set-Location 'C:\Users\RIYA\Desktop\whatsapp\bootcoding-research-projects\havet-Frontend'
npm run dev
```

Open `http://localhost:3001`. Set `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000` in `havet-Frontend\.env.local`.

### Terminal 3 — ngrok webhook tunnel

```
ngrok http 8000
```

In Meta's WhatsApp webhook settings, use the ngrok HTTPS forwarding URL with `/webhooks/whatsapp` appended (for example, `https://<ngrok-host>/webhooks/whatsapp`). Set the webhook verify token to match `WHATSAPP_VERIFY_TOKEN` in the backend environment and subscribe to `messages`. Keep ngrok running; if its URL changes, update the Meta callback URL.

For assessment links opened on a phone connected to the same Wi-Fi, set `ASSESSMENT_BASE_URL` to `http://<PC-LAN-IP>:3001/voice-agent` in the backend environment. Find the PC's IPv4 address with `ipconfig`.

## Flow/API

- `POST /candidate-flow/start`: generate and send OTP via Meta.
- `POST /candidate-flow/verify`: verify OTP, issue bearer session token.
- `POST /candidate-flow/language`, `/interest`, `/consent`; `GET /candidate-flow/session`, `/questions`; `POST /candidate-flow/submit`.
- `POST /send-whatsapp`: send a text message via Cloud API.

The five Picker & Packer questions are demo content. Replace with approved assessment questions before production use.

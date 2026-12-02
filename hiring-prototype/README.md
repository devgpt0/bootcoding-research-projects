# Picker hiring chat

A chat-style skill assessment for Picker & Packer jobs, based on `MockUI.png`.
It fills the screen on phones. On desktop it is the same 360px phone screen, centred.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

If `npm install` fails with `EACCES`, use `npm install --cache ./.npm-cache` once (then delete
that folder), or run the `sudo chown` command npm prints.

## Change things

| What | Where |
| --- | --- |
| Company name, blue tick, voice limits | `lib/config.ts` |
| Role name and all wording | `locales/*.json` |
| Questions, options, correct answers | `lib/questions.ts` |
| Colours and layout | `app/globals.css` |
| Logo, guide photo, wallpaper | `public/` (browser tab icon: `app/icon.svg`) |
| "Call for help" button | set `NEXT_PUBLIC_HELP_PHONE` before building |

The page title is in `app/layout.tsx`, and the saved role id is in `app/api/applications/route.ts`.

## Add a language

1. Copy `locales/en.json` to `locales/<code>.json` and translate the values. Keep `{placeholders}` and `**bold**`.
2. Add one line to `LANGUAGES` in `lib/i18n.ts` (add `rtl: true` for right-to-left scripts).

Missing keys fall back to English. Share a link in a given language with `?lang=hi`.
**Have a native speaker check each translation, especially `consent`, before going live.**

Read-aloud uses voices installed on the device, so the speaker button is hidden when there is none.

## Where answers go

`POST /api/applications` validates answers, scores steps 4 and 5, and saves:

```
data/applications/<id>/application.json
data/applications/<id>/voice.webm | .m4a | .ogg
```

This needs a server with a persistent disk. On Vercel or other serverless hosts, replace
`saveApplication` in `lib/storage.ts` with a database and file storage.

## Before going live

- **Use HTTPS.** Browsers block the microphone on plain `http://` (except `localhost`). Typing still works.
- Add rate limiting and phone verification (OTP). Neither is included, so anyone can submit any number.
- "Already completed" is remembered per browser, not per phone number.
- Answers are personal data: restrict access, and set a privacy notice and a deletion period.
- There is no recruiter dashboard yet. A person should listen to the step 6 answers.

## Live voice answer integration

The final damaged-item assessment question offers a live voice option in English, Hindi, and Marathi. It uses the separate NestJS Socket.IO service; typed answers and the original one-shot voice recording remain available, and the existing assessment scoring and submission endpoint are unchanged.

Set `NEXT_PUBLIC_VOICE_AGENT_URL` in `.env.local` to the NestJS origin. The browser does not receive a Gemini API key. Local development uses the Next.js app on port 3000 and NestJS on port 3001. The backend CORS allowlist must include the frontend origin. Microphone access requires localhost or HTTPS.

Live voice streams microphone audio to Google Gemini. The final candidate transcript is stored as the answer to the damaged-item question. The consent text now discloses this processing. Consent translations should be checked by native speakers before launch.

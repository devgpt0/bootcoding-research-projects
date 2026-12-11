# Havet homepage (Next.js App Router)

## Environment

The frontend and backend use separate environment files. Copy `frontend/.env.example` to `frontend/.env` and `whatsapp_backend/.env.example` to `whatsapp_backend/.env`, then fill in each file's values. Do not commit either `.env` file.


Run the frontend from this folder (the one containing this README and `package.json`):

    npm install
    npm run dev

Then open http://localhost:3010

Run the backend in a second terminal from `whatsapp_backend/nestjs`:

    npm install
    npm run dev

The backend reads settings from `whatsapp_backend/.env` and listens on port 8000 by default. Set `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000` in `frontend/.env` so the browser client can call it.

Phone and OTP requests use `NEXT_PUBLIC_API_URL` to call the NestJS backend. Configure the Meta WhatsApp credentials and `OTP_SECRET` in `whatsapp_backend/.env`.

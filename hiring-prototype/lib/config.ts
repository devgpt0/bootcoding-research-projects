/** Change the employer here. The role name lives in locales/*.json ("role"). */
export const COMPANY = "Havet AI";
/** Blue tick beside the company name. Only keep this on if you really verify employers. */
export const VERIFIED = true;
/** Optional. Adds a "Call for help" button, e.g. NEXT_PUBLIC_HELP_PHONE=+91XXXXXXXXXX */
export const HELP_PHONE = process.env.NEXT_PUBLIC_HELP_PHONE ?? "";
/** NestJS Socket.IO origin; Gemini credentials remain server-side. */
export const VOICE_AGENT_URL = process.env.NEXT_PUBLIC_VOICE_AGENT_URL ?? "http://localhost:3001";

export const MAX_VOICE_SECONDS = 60;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;

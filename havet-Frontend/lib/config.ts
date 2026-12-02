/** Change the employer here. The role name lives in locales/*.json ("role"). */
export const COMPANY = "Havet AI";
export const INTERVIEW = {
  role: "Warehouse Associate",
  location: "Pune",
  roleQuestions: [
    "How would you make sure several orders are packed accurately when you are working under time pressure?",
    "What would you do if you found a damaged product while preparing an order?",
  ],
} as const;
/** Blue tick beside the company name. Only keep this on if you really verify employers. */
export const VERIFIED = true;
/** Optional. Adds a "Call for help" button, e.g. NEXT_PUBLIC_HELP_PHONE=+91XXXXXXXXXX */
export const HELP_PHONE = process.env.NEXT_PUBLIC_HELP_PHONE ?? "";

export const MAX_VOICE_SECONDS = 60;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;

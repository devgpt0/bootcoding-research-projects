
/** Change the employer here. The role name lives in locales/*.json ("role"). */
export const COMPANY = "Havet AI";

export const INTERVIEW = {
  role: "Warehouse Associate",
  location: "Pune",
  salary: process.env.NEXT_PUBLIC_INTERVIEW_SALARY ?? "",
  shift: process.env.NEXT_PUBLIC_INTERVIEW_SHIFT ?? "",

  // These questions are now managed in locales/*.json.
  // Chat.tsx will read the questions using the selected language.
  roleQuestions: [] as string[],
} as const;

/** Blue tick beside the company name. Only keep this on if you really verify employers. */
export const VERIFIED = true;

/** Optional. Adds a "Call for help" button, e.g. NEXT_PUBLIC_HELP_PHONE=+91XXXXXXXXXX */
export const HELP_PHONE = process.env.NEXT_PUBLIC_HELP_PHONE ?? "";

export const MAX_VOICE_SECONDS = 60;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;

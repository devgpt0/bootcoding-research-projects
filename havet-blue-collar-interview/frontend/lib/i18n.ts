import en from "@/locales/en.json";

export type Dict = typeof en;
export type Key = keyof Dict;

type Language = {
  code: string;
  /** Name in its own script, so people can find it without reading English. */
  name: string;
  /** Used for dates and for choosing the read-aloud voice. */
  tag: string;
  rtl?: boolean;
  load: () => Promise<{ default: Partial<Dict> }>;
};

/**
 * TO ADD A LANGUAGE: copy locales/en.json to locales/<code>.json, translate the
 * values, then add one line here. Any missing key is shown in English.
 * Each file is its own chunk, so people only download the language they use.
 */
export const LANGUAGES: Language[] = [
  { code: "en", name: "English", tag: "en-IN", load: async () => ({ default: en }) },
  { code: "hi", name: "हिन्दी", tag: "hi-IN", load: () => import("@/locales/hi.json") },
  { code: "mr", name: "मराठी", tag: "mr-IN", load: () => import("@/locales/mr.json") },
  { code: "bn", name: "বাংলা", tag: "bn-IN", load: () => import("@/locales/bn.json") },
  { code: "ta", name: "தமிழ்", tag: "ta-IN", load: () => import("@/locales/ta.json") },
  { code: "te", name: "తెలుగు", tag: "te-IN", load: () => import("@/locales/te.json") },
  { code: "kn", name: "ಕನ್ನಡ", tag: "kn-IN", load: () => import("@/locales/kn.json") },
  { code: "ur", name: "اردو", tag: "ur-IN", rtl: true, load: () => import("@/locales/ur.json") },
];

export const findLanguage = (code: string | null | undefined) =>
  LANGUAGES.find((l) => l.code === code?.toLowerCase().split("-")[0]);

export type T = (key: Key, vars?: Record<string, string | number>) => string;

export function translator(dict: Partial<Dict>): T {
  return (key, vars = {}) =>
    (dict[key] ?? en[key]).replace(/\{(\w+)\}/g, (m, name) => String(vars[name] ?? m));
}

export { en };

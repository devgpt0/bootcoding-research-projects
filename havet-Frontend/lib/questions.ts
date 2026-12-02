import type { Key } from "./i18n";

// Shared by the chat UI and the API, so both apply exactly the same rules.

export type Answer = {
  at: number;
  text?: string;
  counts?: Record<string, number>;
  /** Browser only. Uploaded as a separate file, never saved in localStorage. */
  audio?: Blob;
};
export type Answers = Record<string, Answer>;

type Base = { id: string; step: number; prompt: Key };
export type Question = Base &
  (
    | { type: "name" | "phone"; placeholder: Key }
    | { type: "choice"; options: { id: string; icon: string; label: Key }[] }
    | { type: "shelf"; shelves: string[]; target: string }
    | { type: "pick"; items: { id: string; icon: string; label: Key; qty: number }[] }
    | { type: "voice" }
  );

export const STEPS: Key[] = ["step1", "step2", "step3", "step4", "step5", "step6"];
export const MAX_PICK = 9;

export const QUESTIONS: Question[] = [
  { id: "name", step: 1, type: "name", prompt: "qName", placeholder: "phName" },
  { id: "phone", step: 1, type: "phone", prompt: "qPhone", placeholder: "phPhone" },
  {
    id: "experience", step: 2, type: "choice", prompt: "qExperience",
    options: [
      { id: "none", icon: "🌱", label: "expNone" },
      { id: "under1", icon: "📦", label: "expUnder1" },
      { id: "1to3", icon: "💪", label: "exp1to3" },
      { id: "over3", icon: "⭐", label: "expOver3" },
    ],
  },
  {
    id: "shift", step: 3, type: "choice", prompt: "qShift",
    options: [
      { id: "morning", icon: "🌅", label: "shiftMorning" },
      { id: "evening", icon: "🌇", label: "shiftEvening" },
      { id: "night", icon: "🌙", label: "shiftNight" },
      { id: "any", icon: "👍", label: "shiftAny" },
    ],
  },
  {
    id: "shelf", step: 4, type: "shelf", prompt: "qShelf", target: "B-17",
    // Look-alike codes on purpose: reading labels correctly is the skill being checked.
    shelves: ["B-71", "D-17", "B-11", "E-17", "B-77", "B-17", "D-71", "P-17", "B-12"],
  },
  {
    id: "pick", step: 5, type: "pick", prompt: "qPick",
    items: [
      { id: "box", icon: "📦", label: "itemBox", qty: 3 },
      { id: "bottle", icon: "🧴", label: "itemBottle", qty: 2 },
      { id: "shirt", icon: "👕", label: "itemShirt", qty: 1 },
    ],
  },
  { id: "damage", step: 6, type: "voice", prompt: "qDamage" },
];

// Code points for "0" in the digit sets used by Indian-language and Arabic keyboards.
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];

/** Accepts native digits, spaces, +91 and a leading 0. Returns 10 digits, or "" if invalid. */
export function cleanPhone(input: string): string {
  const digits = input
    .replace(/\p{Nd}/gu, (ch) => {
      const code = ch.codePointAt(0)!;
      const zero = ZEROS.find((z) => code >= z && code < z + 10);
      return zero === undefined ? ch : String(code - zero);
    })
    .replace(/[\s()+-]/g, "")
    .replace(/^(?:91(?=\d{10}$)|0(?=\d{10}$))/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

export function isValid(q: Question, a: Answer | undefined, hasAudio = !!a?.audio): boolean {
  if (!a || typeof a !== "object") return false;
  const text = typeof a.text === "string" ? a.text.trim() : "";
  switch (q.type) {
    case "name":
      return text.length >= 2 && text.length <= 80;
    case "phone":
      return text !== "" && cleanPhone(text) === text;
    case "choice":
      return q.options.some((o) => o.id === text);
    case "shelf":
      return q.shelves.includes(text);
    case "pick":
      return q.items.every((i) => {
        const n = a.counts?.[i.id];
        return Number.isInteger(n) && n! >= 0 && n! <= MAX_PICK;
      });
    case "voice":
      return hasAudio || (text.length >= 2 && text.length <= 1000);
  }
}

/** Results of the two practical tasks. Never shown to the candidate. */
export function score(answers: Answers): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const q of QUESTIONS) {
    if (q.type === "shelf") result[q.id] = answers[q.id]?.text === q.target;
    if (q.type === "pick") {
      result[q.id] = q.items.every((i) => answers[q.id]?.counts?.[i.id] === i.qty);
    }
  }
  return result;
}

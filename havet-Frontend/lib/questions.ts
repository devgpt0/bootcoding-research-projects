import type { Key } from "./i18n";

export type Answer = {
  at: number;
  text?: string;
  duration?: number;
  counts?: Record<string, number>;
  /** Browser only. Uploaded as a separate file, never saved in localStorage. */
  audio?: Blob;
};
export type Answers = Record<string, Answer>;

type Base = { id: string; step: number; prompt: Key };
export type Question = Base & (
  | { type: "choice"; options: { id: string; icon: string; label: Key }[] }
  | { type: "voice" }
);

export const STEPS: Key[] = ["tapToStart", "chooseLanguage", "volumeCheck", "jobDetailsTitle", "interviewStep1", "interviewStep2", "interviewStep3", "interviewStep4", "interviewStep5"];
export const MAX_PICK = 9;

// The interview is intentionally configured in one place. Replace the role,
// location, and final two prompts here for another job opening.
export const QUESTIONS: Question[] = [
  { id: "fullName", step: 5, type: "voice", prompt: "qName" },
  { id: "experience", step: 6, type: "voice", prompt: "qWorkExperience" },
  {
    id: "location", step: 7, type: "choice", prompt: "qLocation",
    options: [
      { id: "yes", icon: "✓", label: "yes" },
      { id: "no", icon: "×", label: "no" },
    ],
  },
  { id: "roleQuestion1", step: 8, type: "voice", prompt: "qRole1" },
  { id: "roleQuestion2", step: 9, type: "voice", prompt: "qRole2" },
];

export function isValid(q: Question, a: Answer | undefined, hasAudio = !!a?.audio): boolean {
  if (!a || typeof a !== "object") return false;
  const text = typeof a.text === "string" ? a.text.trim() : "";
  if (q.type === "choice") return q.options.some((o) => o.id === text);
  return hasAudio;
}

export function score(_answers: Answers): Record<string, boolean> {
  return {};
}

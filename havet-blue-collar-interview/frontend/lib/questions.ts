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

type Base = { id: string; step: number; prompt?: Key; text?: string };
export type Question = Base & (
  | { type: "choice"; options: { id: string; icon: string; label: Key }[] }
  | { type: "voice"; transcribe?: boolean }
);

export type RawRoleQuestion = {
  id: string;
  type: "voice" | "choice";
  text: string;
  options?: Array<{ id: string; icon: string; labelKey: Key }>;
};

export const STEPS: Key[] = ["tapToStart", "chooseLanguage", "volumeCheck", "jobDetailsTitle", "interviewStep1", "interviewStep2", "interviewStep3", "interviewStep4", "interviewStep5"];
export const MAX_PICK = 9;

export const DEFAULT_QUESTIONS: Question[] = [
  { id: "fullName", step: 5, type: "voice", transcribe: true, prompt: "qName" },
  { id: "experience", step: 6, type: "voice", transcribe: true, prompt: "qWorkExperience" },
  {
    id: "location", step: 7, type: "choice", prompt: "qLocation",
    options: [
      { id: "yes", icon: "✓", label: "yes" },
      { id: "no", icon: "×", label: "no" },
    ],
  },
  { id: "roleQuestion1", step: 8, type: "voice", transcribe: true, prompt: "qRole1" },
  { id: "roleQuestion2", step: 9, type: "voice", transcribe: true, prompt: "qRole2" },
];

export const QUESTIONS: Question[] = DEFAULT_QUESTIONS;

export function buildDynamicQuestions(raw: RawRoleQuestion[]): Question[] {
  return raw.map((q, index) => {
    const step = 5 + index;
    if (q.type === "choice" && Array.isArray(q.options)) {
      return {
        id: q.id,
        step,
        type: "choice",
        text: q.text,
        options: q.options.map((o) => ({
          id: o.id,
          icon: o.icon,
          label: o.labelKey,
        })),
      };
    }
    return {
  id: q.id,
  step,
  type: "voice",
  text: q.text,
  transcribe: true,
};
  });
}

export function isValid(q: Question, a: Answer | undefined, hasAudio = !!a?.audio): boolean {
  if (!a || typeof a !== "object") return false;
  const text = typeof a.text === "string" ? a.text.trim() : "";
  if (q.type === "choice") return q.options.some((o) => o.id === text);
  return hasAudio;
}

export function score(_answers: Answers): Record<string, boolean> {
  return {};
}

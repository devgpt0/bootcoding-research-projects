import { QUESTIONS, isValid, type Answers } from "./questions";

/** Progress kept on this phone, so a closed tab or lost signal doesn't lose answers. */
export type Session = { id: string; consentAt: number | null; answers: Answers; doneAt: number | null };

const KEY = "hiring-session-v1";
const LANG_KEY = "hiring-lang";

/** crypto.randomUUID() is missing on plain http, e.g. when testing on a phone over Wi-Fi. */
function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

export const newSession = (): Session => ({ id: uuid(), consentAt: null, answers: {}, doneAt: null });

export function loadSession(): Session {
  const fresh = newSession();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!saved || typeof saved.id !== "string") return fresh;
    const answers: Answers = {};
    for (const q of QUESTIONS) {
      const a = saved.answers?.[q.id];
      // Stop at the first gap so answers always stay in order.
      if (!isValid(q, a, false)) break;
      answers[q.id] = a;
    }
    return {
      id: saved.id,
      consentAt: Number(saved.consentAt) || null,
      doneAt: Number(saved.doneAt) || null,
      answers,
    };
  } catch {
    return fresh;
  }
}

export function saveSession(s: Session) {
  // Storage can be blocked or full. The chat still works, it just won't resume.
  try {
    const answers = Object.fromEntries(Object.entries(s.answers).filter(([, a]) => !a.audio));
    localStorage.setItem(KEY, JSON.stringify({ ...s, answers }));
  } catch {}
}

export function loadLang(): string | null {
  try { return localStorage.getItem(LANG_KEY); } catch { return null; }
}

export function saveLang(code: string) {
  try { localStorage.setItem(LANG_KEY, code); } catch {}
}

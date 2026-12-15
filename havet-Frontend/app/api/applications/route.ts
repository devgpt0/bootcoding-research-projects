import { INTERVIEW, MAX_VOICE_BYTES } from "@/lib/config";
import { findLanguage } from "@/lib/i18n";
import { isValid, QUESTIONS, score, type Answers } from "@/lib/questions";
import { saveApplication } from "@/lib/storage";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AUDIO_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_VOICE_BYTES * 5 + 64 * 1024) {
    return fail(413, "too_large");
  }

  let body: { id?: unknown; lang?: unknown; consentAt?: unknown; answers?: Answers } | null;
  let form: FormData;
  try {
    form = await request.formData();
    body = JSON.parse(String(form.get("application")));
  } catch {
    return fail(400, "bad_request");
  }

  const { id, lang, consentAt, answers } = body ?? {};
  if (typeof id !== "string" || !UUID.test(id)) return fail(400, "bad_id");
  if (typeof consentAt !== "number" || !Number.isFinite(consentAt)) return fail(400, "no_consent");
  if (!answers || typeof answers !== "object") return fail(400, "no_answers");
  const language = findLanguage(typeof lang === "string" ? lang : "");
  if (!language || !["en", "hi", "mr"].includes(language.code)) return fail(400, "unsupported_language");

  const voices: { questionId: string; ext: string; bytes: Uint8Array }[] = [];
  for (const q of QUESTIONS) {
    const audio = form.get(`audio:${q.id}`);
    if (audio instanceof File) {
      const ext = AUDIO_EXT[audio.type.split(";")[0].trim().toLowerCase()];
      if (!ext || audio.size === 0) return fail(400, "bad_audio");
      if (audio.size > MAX_VOICE_BYTES) return fail(413, "too_large");
      voices.push({ questionId: q.id, ext, bytes: new Uint8Array(await audio.arrayBuffer()) });
    }
  }

  // Copy known fields only, so nothing unexpected reaches storage.
  const clean: Answers = {};
  for (const q of QUESTIONS) {
    const a = answers[q.id];
    const hasAudio = voices.some((voice) => voice.questionId === q.id);
    if (!isValid(q, a, hasAudio)) return fail(400, `invalid_${q.id}`);
    clean[q.id] = { at: Number(a.at) || 0 };
    if (a.text) clean[q.id].text = a.text.trim();
    if (typeof a.duration === "number" && Number.isFinite(a.duration)) {
      clean[q.id].duration = Math.max(0, Math.floor(a.duration));
    }
  }

  try {
    await saveApplication(
      id,
      {
        id,
        role: INTERVIEW.role,
        location: INTERVIEW.location,
        lang: language.code,
        speechLocale: language.tag,
        assistantVoice: "Kore",
        consentAt: new Date(Math.min(Math.max(consentAt, 0), Date.now())).toISOString(),
        receivedAt: new Date().toISOString(),
        answers: clean,
        voiceFiles: voices.map((voice) => `voice-${voice.questionId}.${voice.ext}`),
        score: score(clean),
      },
      voices,
    );
  } catch (e) {
    console.error("Could not save application", id, e);
    return fail(500, "not_saved");
  }
  return Response.json({ ok: true });
}

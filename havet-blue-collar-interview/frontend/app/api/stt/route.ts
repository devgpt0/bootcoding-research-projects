
import { MAX_VOICE_BYTES } from "@/lib/config";

export const runtime = "nodejs";

const languageCodes: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
  bn: "bn-IN",
  ta: "ta-IN",
  te: "te-IN",
  kn: "kn-IN",
  ur: "ur-IN",
};

const allowedAudioTypes = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/mpeg",
  "audio/aac",
  "audio/flac",
]);

export async function POST(request: Request) {
  const provider =
    process.env.STT_PROVIDER?.trim().toLowerCase() || "sarvam";

  if (provider !== "sarvam") {
    return Response.json(
      { error: "Unsupported STT provider" },
      { status: 501 }
    );
  }

  const apiKey = process.env.SARVAM_API_KEY;

  if (!apiKey) {
    return Response.json(
      { error: "SARVAM_API_KEY is missing" },
      { status: 500 }
    );
  }

  let form: FormData;

  try {
    form = await request.formData();
  } catch {
    return Response.json(
      { error: "Invalid audio upload" },
      { status: 400 }
    );
  }

  const audio = form.get("audio");
  const language = form.get("language");
  const duration = Number(form.get("duration"));

  if (!(audio instanceof File) || audio.size === 0) {
    return Response.json(
      { error: "Audio recording is required" },
      { status: 400 }
    );
  }

  if (audio.size > MAX_VOICE_BYTES) {
    return Response.json(
      { error: "Audio recording is too large" },
      { status: 413 }
    );
  }

  if (typeof language !== "string" || !languageCodes[language]) {
    return Response.json(
      { error: "Unsupported language" },
      { status: 400 }
    );
  }

  if (
    !Number.isFinite(duration) ||
    duration < 0 ||
    duration >= 30
  ) {
    return Response.json(
      {
        error:
          "Short-answer transcription supports recordings under 30 seconds",
      },
      { status: 400 }
    );
  }

  const mimeType = audio.type.split(";")[0].trim().toLowerCase();

  if (!allowedAudioTypes.has(mimeType)) {
    return Response.json(
      { error: "Unsupported audio format" },
      { status: 415 }
    );
  }

  // Normalize the MIME type while preserving the original audio bytes.
  const audioBuffer = await audio.arrayBuffer();

  const normalizedAudio = new File(
    [audioBuffer],
    "answer.webm",
    { type: mimeType }
  );

  const sarvamForm = new FormData();

  sarvamForm.set(
    "file",
    normalizedAudio,
    "answer.webm"
  );

  sarvamForm.set(
    "model",
    process.env.SARVAM_STT_MODEL || "saaras:v4"
  );

  sarvamForm.set("mode", "transcribe");
  sarvamForm.set("language_code", languageCodes[language]);

  try {
    const response = await fetch(
      "https://api.sarvam.ai/speech-to-text",
      {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
        },
        body: sarvamForm,
        signal: request.signal,
      }
    );

    if (!response.ok) {
      const providerError = await response.text();

      console.error("Sarvam STT failed:", {
        status: response.status,
        error: providerError,
        audioSize: audio.size,
        audioType: audio.type,
        normalizedType: normalizedAudio.type,
        duration,
        language: languageCodes[language],
      });

      return Response.json(
        {
          error: "Sarvam STT failed",
          details: providerError,
        },
        { status: response.status }
      );
    }

    const result = (await response.json()) as {
      transcript?: unknown;
      language_code?: unknown;
    };

    if (typeof result.transcript !== "string") {
      return Response.json(
        { error: "Sarvam returned no transcript" },
        { status: 502 }
      );
    }

    return Response.json({
      transcript: result.transcript,
      languageCode:
        typeof result.language_code === "string"
          ? result.language_code
          : languageCodes[language],
    });
  } catch (error) {
    if (request.signal.aborted) {
      return Response.json(
        { error: "Transcription cancelled" },
        { status: 499 }
      );
    }

    console.error("Sarvam STT request failed:", error);

    return Response.json(
      { error: "Sarvam STT request failed" },
      { status: 502 }
    );
  }
}

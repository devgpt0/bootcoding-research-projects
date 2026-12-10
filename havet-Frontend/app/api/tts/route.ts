export const runtime = "nodejs";

const languageMap: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
  bn: "bn-IN",
  ta: "ta-IN",
  te: "te-IN",
  kn: "kn-IN",
};

export async function POST(request: Request) {
  try {
    const apiKey = process.env.SARVAM_API_KEY;

    if (!apiKey) {
      return Response.json(
        { error: "SARVAM_API_KEY is missing" },
        { status: 500 }
      );
    }

    const body = await request.json();
    const { text, language } = body;

    if (typeof text !== "string" || !text.trim()) {
      return Response.json(
        { error: "Text is required" },
        { status: 400 }
      );
    }

    if (text.length > 3500) {
      return Response.json(
        { error: "Text must not exceed 3500 characters" },
        { status: 400 }
      );
    }

    if (typeof language !== "string" || !languageMap[language]) {
      return Response.json(
        { error: "Unsupported language" },
        { status: 400 }
      );
    }

    const languageCode = languageMap[language];

    const response = await fetch(
      "https://api.sarvam.ai/text-to-speech/stream",
      {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: text.trim(),
          model: process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash",
          language_code: languageCode,
          speaker: "ishita_enhi_customer",
          output_audio_codec: "mp3",
          speech_sample_rate: 22050,
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();

      console.error("Sarvam TTS error:", response.status, error);

      return Response.json(
        { error: `Sarvam TTS failed: ${response.status}` },
        { status: response.status }
      );
    }

    if (!response.body) {
      return Response.json(
        { error: "Sarvam returned an empty audio stream" },
        { status: 500 }
      );
    }

    return new Response(response.body, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Sarvam TTS error:", error);

    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate speech",
      },
      { status: 500 }
    );
  }
}
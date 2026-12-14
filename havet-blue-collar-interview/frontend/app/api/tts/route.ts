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
      console.error("SARVAM_API_KEY is missing from frontend/.env");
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

    const requestBody = JSON.stringify({
      text: text.trim(),
      model: process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash",
      language_code: languageCode,
      speaker: "ishita_enhi_customer",
      output_audio_codec: "mp3",
      speech_sample_rate: 22050,
    });

    let response!: Response;
    let providerError = "";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await fetch("https://api.sarvam.ai/text-to-speech/stream", {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
          "Content-Type": "application/json",
        },
        body: requestBody,
        signal: request.signal,
      });

      if (response.ok) break;

      providerError = await response.text();
      const retryable = [500, 502, 503].includes(response.status);
      if (retryable && attempt < 2 && !request.signal.aborted) {
        console.warn(`Sarvam TTS returned ${response.status}; retrying (${attempt + 1}/2).`);
        await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
        continue;
      }

      console.error("Sarvam TTS error:", response.status, providerError);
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



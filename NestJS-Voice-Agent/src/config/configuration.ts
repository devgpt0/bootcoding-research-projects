export default () => ({
  app: {
    port: Number.parseInt(process.env.PORT ?? '3000', 10),
    environment: process.env.NODE_ENV ?? 'development',
  },
  ai: {
    provider: process.env.AI_PROVIDER ?? 'stub',
    apiKey: process.env.AI_API_KEY ?? '',
    model: process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
    liveModel: process.env.GEMINI_LIVE_MODEL ?? 'gemini-3.8-live',
    voiceInstructions: process.env.VOICE_AGENT_SYSTEM_INSTRUCTION ?? '',
  },
  voiceAgent: {
    corsOrigins: (process.env.VOICE_AGENT_CORS_ORIGIN ?? 'http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000,http://127.0.0.1:3000')
      .split(',').map((origin) => origin.trim()).filter(Boolean),
  },
  speech: {
    sttProvider: process.env.STT_PROVIDER ?? 'stub',
    ttsProvider: process.env.TTS_PROVIDER ?? 'stub',
  },
  telephony: {
    provider: process.env.TELEPHONY_PROVIDER ?? 'stub',
    webhookSecret: process.env.TELEPHONY_WEBHOOK_SECRET ?? '',
  },
});

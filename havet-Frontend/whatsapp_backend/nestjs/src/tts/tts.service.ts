import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

const languageMap: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  kn: 'kn-IN',
};

@Injectable()
export class TtsService {
  async synthesizeSpeech(text: unknown, language: unknown): Promise<Buffer> {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      throw new InternalServerErrorException('SARVAM_API_KEY is missing');
    }

    if (typeof text !== 'string' || !text.trim()) {
      throw new BadRequestException('Text is required');
    }

    if (text.length > 3500) {
      throw new BadRequestException('Text must not exceed 3500 characters');
    }

    if (typeof language !== 'string' || !languageMap[language]) {
      throw new BadRequestException('Unsupported language');
    }

    const languageCode = languageMap[language];

    const response = await fetch('https://api.sarvam.ai/text-to-speech/stream', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text.trim(),
        model: process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
        language_code: languageCode,
        speaker: 'ishita_enhi_customer',
        output_audio_codec: 'mp3',
        speech_sample_rate: 22050,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Sarvam TTS error:', response.status, errorText);
      throw new HttpException(`Sarvam TTS failed: ${response.status}`, response.status);
    }

    if (!response.body) {
      throw new InternalServerErrorException('Sarvam returned an empty audio stream');
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}


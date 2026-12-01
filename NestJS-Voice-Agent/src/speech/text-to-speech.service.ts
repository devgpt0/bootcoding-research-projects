import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class TextToSpeechService {
  constructor(private readonly config: ConfigService) {}
  providerName(): string { return this.config.get<string>('speech.ttsProvider', 'stub'); }
  async synthesize(_text: string): Promise<Buffer> { throw new Error(`Text-to-speech provider "${this.providerName()}" is not configured.`); }
}

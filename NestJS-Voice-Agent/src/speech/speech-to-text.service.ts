import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class SpeechToTextService {
  constructor(private readonly config: ConfigService) {}
  providerName(): string { return this.config.get<string>('speech.sttProvider', 'stub'); }
  async transcribe(_audio: Buffer): Promise<string> { throw new Error(`Speech-to-text provider "${this.providerName()}" is not configured.`); }
}

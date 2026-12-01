import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class TelephonyService {
  private readonly logger = new Logger(TelephonyService.name);
  constructor(private readonly config: ConfigService) {}
  providerName(): string { return this.config.get<string>('telephony.provider', 'stub'); }
  handleWebhook(payload: unknown) { this.logger.log('Received telephony webhook'); return { accepted: true, provider: this.providerName(), received: payload !== undefined }; }
}

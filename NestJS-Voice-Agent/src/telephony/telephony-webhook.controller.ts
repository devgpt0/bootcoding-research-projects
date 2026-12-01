import { Body, Controller, Post } from '@nestjs/common';
import { TelephonyService } from './telephony.service';
@Controller('telephony/webhooks')
export class TelephonyWebhookController {
  constructor(private readonly telephony: TelephonyService) {}
  @Post() receive(@Body() payload: unknown) { return this.telephony.handleWebhook(payload); }
}

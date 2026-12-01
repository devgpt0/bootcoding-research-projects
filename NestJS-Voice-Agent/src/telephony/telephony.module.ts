import { Module } from '@nestjs/common';
import { TelephonyService } from './telephony.service';
import { TelephonyWebhookController } from './telephony-webhook.controller';
@Module({ controllers: [TelephonyWebhookController], providers: [TelephonyService], exports: [TelephonyService] })
export class TelephonyModule {}

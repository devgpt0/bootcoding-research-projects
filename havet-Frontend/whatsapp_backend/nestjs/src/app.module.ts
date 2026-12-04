import { Module } from '@nestjs/common';
import { WhatsAppService } from './whatsapp.service';
import { CandidateFlowService } from './candidate-flow.service';
import { CandidateFlowController } from './candidate-flow.controller';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';

@Module({
  controllers: [CandidateFlowController, WhatsAppWebhookController],
  providers: [WhatsAppService, CandidateFlowService],
})
export class AppModule {}

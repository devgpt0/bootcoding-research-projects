import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CandidateFlow } from './candidate-flow.entity';
import { CandidateFlowController } from './candidate-flow.controller';
import { CandidateFlowService } from './candidate-flow.service';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { WhatsAppService } from './whatsapp.service';

@Module({
  imports: [TypeOrmModule.forFeature([CandidateFlow])],
  controllers: [CandidateFlowController, WhatsAppWebhookController],
  providers: [WhatsAppService, CandidateFlowService],
})
export class CandidateFlowModule {}

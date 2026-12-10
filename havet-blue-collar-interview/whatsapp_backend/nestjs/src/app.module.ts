import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { WhatsAppService } from './whatsapp.service';
import { CandidateFlowService } from './candidate-flow.service';
import { CandidateFlowController } from './candidate-flow.controller';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { TtsModule } from './tts/tts.module';
import { ApplicationsModule } from './applications/applications.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TtsModule,
    ApplicationsModule,
  ],
  controllers: [CandidateFlowController, WhatsAppWebhookController],
  providers: [WhatsAppService, CandidateFlowService],
})
export class AppModule {}
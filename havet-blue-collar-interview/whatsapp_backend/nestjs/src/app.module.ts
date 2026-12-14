import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import * as path from 'node:path';
import { WhatsAppService } from './whatsapp.service';
import { CandidateFlowService } from './candidate-flow.service';
import { CandidateFlowController } from './candidate-flow.controller';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { TtsModule } from './tts/tts.module';
import { ApplicationsModule } from './applications/applications.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), '..', '.env'),
        path.resolve(process.cwd(), '.env'),
      ],
    }),
    TtsModule,
    ApplicationsModule,
    PrismaModule,
  ],
  controllers: [CandidateFlowController, WhatsAppWebhookController],
  providers: [WhatsAppService, CandidateFlowService],
})
export class AppModule {}

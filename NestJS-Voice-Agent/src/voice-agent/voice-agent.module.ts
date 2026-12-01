
import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { LanguageModule } from '../language/language.module';
import { QualificationModule } from '../qualification/qualification.module';
import { SkillVerificationModule } from '../skill-verification/skill-verification.module';
import { SpeechModule } from '../speech/speech.module';

import { VoiceAgentController } from './voice-agent.controller';
import { VoiceAgentService } from './voice-agent.service';
import { VoiceAgentGateway } from './voice-agent.gateway';

@Module({
  imports: [
    AiModule,
    LanguageModule,
    QualificationModule,
    SkillVerificationModule,
    SpeechModule,
  ],
  controllers: [VoiceAgentController],
  providers: [VoiceAgentService, VoiceAgentGateway],
})
export class VoiceAgentModule {}

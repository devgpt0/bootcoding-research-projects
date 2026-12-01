import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { AiModule } from './ai/ai.module';
import { LanguageModule } from './language/language.module';
import { QualificationModule } from './qualification/qualification.module';
import { SkillVerificationModule } from './skill-verification/skill-verification.module';
import { SpeechModule } from './speech/speech.module';
import { TelephonyModule } from './telephony/telephony.module';
import { VoiceAgentModule } from './voice-agent/voice-agent.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration], envFilePath: ['.env'] }),
    AiModule, LanguageModule, QualificationModule, SkillVerificationModule,
    SpeechModule, TelephonyModule, VoiceAgentModule,
  ],
})
export class AppModule {}

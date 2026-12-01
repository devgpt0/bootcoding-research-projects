
import { Injectable } from '@nestjs/common';
import { HealthResponseDto } from '../common/dto/health-response.dto';
import { AiService } from '../ai/llm.service';
import { LanguageService } from '../language/language.service';
import { QualificationService } from '../qualification/qualification.service';
import { SkillVerificationService } from '../skill-verification/skill-verification.service';
import { SpeechToTextService } from '../speech/speech-to-text.service';
import { TextToSpeechService } from '../speech/text-to-speech.service';

@Injectable()
export class VoiceAgentService {
  constructor(
    private readonly ai: AiService,
    private readonly language: LanguageService,
    private readonly qualification: QualificationService,
    private readonly skills: SkillVerificationService,
    private readonly stt: SpeechToTextService,
    private readonly tts: TextToSpeechService,
  ) {}

  health(): HealthResponseDto {
    return {
      status: 'ok',
      service: 'voice-agent',
      timestamp: new Date().toISOString(),
    };
  }

  getCapabilities() {
    return {
      modules: [
        'speech',
        'ai',
        'language',
        'qualification',
        'skill-verification',
      ],
      providersConfigured: [
        this.ai.providerName,
        this.language.constructor.name,
        this.qualification.constructor.name,
        this.skills.constructor.name,
        this.stt.constructor.name,
        this.tts.constructor.name,
      ],
    };
  }

  async chat(message: string): Promise<{ reply: string }> {
    const prompt = this.ai.buildConversationPrompt(
      `Candidate message: ${message}
Respond naturally as a candidate verification interviewer.`,
    );

    const reply = await this.ai.generateResponse(prompt);

    return { reply };
  }
}

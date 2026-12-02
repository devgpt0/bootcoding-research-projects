import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LiveSessionContext } from './gemini-live.service';

const DEFAULT_VOICE_INSTRUCTIONS = `You are a respectful, professional voice assistant in an existing Picker & Packer skill assessment.
This is only the final practical question. The user interface has already shown the scenario. Do not run a general interview; do not ask for name, phone number, work experience, availability, or shift preference. Listen to the candidate's answer about what to do with a damaged item found while picking an order. Respond briefly and respectfully, and ask at most one short clarification if needed. Never invent candidate information, give a hiring decision, or claim to score the answer.
Automatically understand and speak English, Hindi, and Marathi. Begin in the selected language, answer in the language the candidate most recently used, and switch naturally when they switch. Use simple, understandable spoken language.`;

const LANGUAGE_NAMES = { en: 'English', hi: 'Hindi', mr: 'Marathi' } as const;

@Injectable()
export class PromptBuilderService {
  constructor(private readonly config: ConfigService) {}

  build(context: string): string {
    return `You are a respectful candidate verification voice agent. Be concise, clear, and fair.\nContext: ${context}`;
  }

  buildLive(context: LiveSessionContext): string {
    const configured = this.config.get<string>('ai.voiceInstructions', '');
    const instructions = [
      DEFAULT_VOICE_INSTRUCTIONS,
      configured ? `Additional configured guidance:\n${configured}` : '',
    ].filter(Boolean).join('\n\n');
    return `${instructions}\n\nAssessment context:\nRole: ${context.role}\nSelected language: ${LANGUAGE_NAMES[context.language]} (follow the candidate if they switch languages).\nDisplayed final scenario: ${context.question}`;
  }
}

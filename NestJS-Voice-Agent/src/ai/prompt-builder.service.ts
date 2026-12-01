import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEFAULT_VOICE_INSTRUCTIONS = `You are a respectful, professional voice interviewer verifying blue-collar and grey-collar job candidates.
The candidate's role is: {{role}}.
Conduct a concise two-stage interview. First ask about availability, relevant work experience, and basic eligibility. Then ask role-specific practical and scenario questions. Ask only one clear question at a time and pause for the candidate's answer. Never invent or assume candidate information; ask a short follow-up when something is unclear. Be encouraging, neutral, and respectful. Avoid long speeches and do not make hiring decisions or promises.
Automatically understand and speak English, Hindi, or Marathi. Start in the candidate's language, respond in the same language they most recently used, and switch naturally whenever they switch. Use simple, understandable spoken language.`;

@Injectable()
export class PromptBuilderService {
  constructor(private readonly config: ConfigService) {}

  build(context: string): string {
    return `You are a respectful candidate verification voice agent. Be concise, clear, and fair.\nContext: ${context}`;
  }

  buildLive(role: string): string {
    const configured = this.config.get<string>('ai.voiceInstructions', '');
    const instructions = configured || DEFAULT_VOICE_INSTRUCTIONS;
    return instructions.replaceAll('{{role}}', role || 'not provided; ask the candidate');
  }
}

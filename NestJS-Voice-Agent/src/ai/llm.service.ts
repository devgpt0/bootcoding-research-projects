
import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { PromptBuilderService } from './prompt-builder.service';

@Injectable()
export class AiService {
  constructor(
    private readonly config: ConfigService,
    private readonly prompts: PromptBuilderService,
  ) {}

  get providerName(): string {
    return this.config.get<string>('ai.provider', 'stub');
  }

  buildConversationPrompt(context: string): string {
    return this.prompts.build(context);
  }

  async generateResponse(prompt: string): Promise<string> {
    if (this.providerName !== 'gemini') {
      throw new ServiceUnavailableException(
        `AI provider "${this.providerName}" is not configured.`,
      );
    }

    const apiKey = this.config.get<string>('ai.apiKey', '');

    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Gemini API key is missing. Check your .env file.',
      );
    }

    const model = this.config.get<string>(
      'ai.model',
      'gemini-3.8-flash',
    );

    try {
      const ai = new GoogleGenAI({ apiKey });

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
      });

      const reply = response.text?.trim();

      if (!reply) {
        throw new Error('Gemini returned an empty response.');
      }

      return reply;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      throw new BadGatewayException(
        'Failed to generate a response from Gemini.',
      );
    }
  }
}

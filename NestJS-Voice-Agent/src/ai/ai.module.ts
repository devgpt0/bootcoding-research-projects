import { Module } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_LIVE_CLIENT_FACTORY,
} from './gemini-live.service';
import { GeminiLiveService } from './gemini-live.service';
import { PromptBuilderService } from './prompt-builder.service';
import { AiService } from './llm.service';

@Module({
  providers: [
    GeminiLiveService,
    PromptBuilderService,
    AiService,
    {
      provide: GEMINI_LIVE_CLIENT_FACTORY,
      useFactory: () => (apiKey: string) =>
        new GoogleGenAI({
          apiKey,
          apiVersion: 'v1beta',
        }),
    },
  ],
  exports: [GeminiLiveService, AiService],
})
export class AiModule {}
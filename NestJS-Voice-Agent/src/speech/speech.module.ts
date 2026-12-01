import { Module } from '@nestjs/common';
import { SpeechToTextService } from './speech-to-text.service';
import { TextToSpeechService } from './text-to-speech.service';
@Module({ providers: [SpeechToTextService, TextToSpeechService], exports: [SpeechToTextService, TextToSpeechService] })
export class SpeechModule {}

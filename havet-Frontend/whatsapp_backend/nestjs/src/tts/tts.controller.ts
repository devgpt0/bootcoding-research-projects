import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import { TtsService } from './tts.service';

@Controller(['api/tts', 'tts'])
export class TtsController {
  constructor(private readonly ttsService: TtsService) {}

  @Post()
  @HttpCode(200)
  async generateSpeech(
    @Body() body: { text?: unknown; language?: unknown },
    @Res() res: any,
  ) {
    const audioBuffer = await this.ttsService.synthesizeSpeech(body?.text, body?.language);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(audioBuffer);
  }
}


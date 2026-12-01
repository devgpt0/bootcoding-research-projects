
import { Body, Controller, Get, Post } from '@nestjs/common';
import { VoiceAgentService } from './voice-agent.service';
import { ChatRequestDto } from './dto/chat-request.dto';

@Controller()
export class VoiceAgentController {
  constructor(private readonly voiceAgent: VoiceAgentService) {}

  @Get('health')
  health() {
    return this.voiceAgent.health();
  }

  @Get('voice-agent/capabilities')
  capabilities() {
    return this.voiceAgent.getCapabilities();
  }

  @Post('voice-agent/chat')
  chat(@Body() body: ChatRequestDto) {
    return this.voiceAgent.chat(body.message);
  }
}

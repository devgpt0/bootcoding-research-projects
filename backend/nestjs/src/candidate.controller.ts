import { Body, Controller, Get, Headers, Post, Query } from '@nestjs/common';
import { CandidateService } from './candidate.service';
@Controller()
export class CandidateController {
  constructor(private readonly service: CandidateService) {}
  @Get() home() { return { message: 'NestJS WhatsApp candidate API is running' }; }
  @Post('candidate-flow/start') start(@Body() body: any) { return this.service.start(body); }
  @Post('candidate-flow/verify') verify(@Body() body: any) { return this.service.verify(body); }
  @Post('candidate-flow/language') language(@Body() body: any, @Headers('authorization') auth?: string) { return this.service.language(body, auth); }
  @Post('candidate-flow/interest') interest(@Body() body: any, @Headers('authorization') auth?: string) { return this.service.interest(body, auth); }
  @Post('candidate-flow/consent') consent(@Body() body: any, @Headers('authorization') auth?: string) { return this.service.consent(body, auth); }
  @Get('candidate-flow/session') session(@Headers('authorization') auth?: string) { return this.service.session(auth); }
  @Get('candidate-flow/questions') questions(@Headers('authorization') auth?: string) { return this.service.questions(auth); }
  @Post('candidate-flow/submit') submit(@Body() body: any, @Headers('authorization') auth?: string) { return this.service.submit(body, auth); }
  @Post('send-whatsapp') send(@Body() body: any) { return this.service.sendText(body); }
  @Get('webhooks/whatsapp') verifyWebhook(@Query() query: any) { return this.service.verifyWebhook(query); }
  @Post('webhooks/whatsapp') receiveWebhook(@Body() body: any) { return this.service.receiveWebhook(body); }
}

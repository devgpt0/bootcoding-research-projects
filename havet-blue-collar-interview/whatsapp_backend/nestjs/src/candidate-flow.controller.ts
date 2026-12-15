import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Body, Controller, Get, Headers, InternalServerErrorException, Param, Post, Query } from '@nestjs/common';
import { CandidateFlowService } from './candidate-flow.service';

@Controller('candidate-flow')
export class CandidateFlowController {
  constructor(private readonly flow: CandidateFlowService) {}

  @Post('start')
  start(@Body() b: { name?: string; phone?: string; phone_number?: string; company?: string; role?: unknown }) {
    return this.flow.start(b.name, b.phone ?? b.phone_number ?? '', b.company, b.role);
  }

  @Post('verify')
  verify(@Body() b: { phone?: string; phone_number?: string; otp?: string; code?: string }) {
    return this.flow.verify(b.phone ?? b.phone_number ?? '', b.otp ?? b.code ?? '');
  }

  @Get('assessment/:code')
  assessment(@Param('code') code: string) {
    return this.flow.getAssessment(code);
  }

  @Post('assessment/:code/answer')
  assessmentAnswer(@Param('code') code: string, @Body() b: { index?: unknown; answer?: unknown }) {
    return this.flow.saveAssessmentAnswer(code, b.index, b.answer);
  }

  @Post('assessment/:code/submit')
  submitAssessment(@Param('code') code: string) {
    return this.flow.submitAssessment(code);
  }

  @Get('session')
  session(@Query('phone') phone: string, @Headers('authorization') authorization?: string) {
    return this.flow.session(phone, authorization);
  }

  @Post('language')
  language(@Body() b: { language?: unknown }, @Headers('authorization') authorization?: string) {
    return this.flow.language(b.language, authorization);
  }

  @Post('interest')
  interest(@Body() b: { interested?: unknown }, @Headers('authorization') authorization?: string) {
    return this.flow.interest(b.interested, authorization);
  }

  @Post('consent')
  consent(@Body() b: { accepted?: unknown }, @Headers('authorization') authorization?: string) {
    return this.flow.consent(b.accepted, authorization);
  }

  @Get('questions')
  questions(@Headers('authorization') authorization?: string) {
    return this.flow.questions(authorization);
  }

  @Get('role-questions')
  roleQuestions(@Query('role') role?: string) {
    const filePath = [
      join(__dirname, 'questions.json'),
      join(process.cwd(), 'src', 'questions.json'),
    ].find(existsSync);
    if (!filePath) throw new InternalServerErrorException('Role questions data file could not be found');
    const raw = readFileSync(filePath, 'utf8');
    const data = JSON.parse(raw) as {
      roles?: Array<{ role: string; questions: unknown[] }>;
    };
    const roles = data.roles ?? [];
    const normalized = role?.trim().toLowerCase();
    const matched =
      (normalized
        ? roles.find((r) => r.role.toLowerCase() === normalized)
        : undefined) ?? roles[0];

    return {
      role: matched?.role ?? role ?? '',
      questions: matched?.questions ?? [],
    };
  }

  @Post('submit')
  submit(@Body() b: { answers?: unknown }, @Headers('authorization') authorization?: string) {
    return this.flow.submit(b.answers, authorization);
  }

  @Get('all')
  all() {
    return this.flow.list();
  }

  @Post('profile')
  profile(
    @Body() b: { gender?: unknown; ageRange?: unknown; locationPreference?: unknown },
    @Headers('authorization') authorization?: string,
  ) {
    return this.flow.saveProfile(b.gender, b.ageRange, b.locationPreference, authorization);
  }
}

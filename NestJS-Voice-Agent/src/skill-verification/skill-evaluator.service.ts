import { Injectable } from '@nestjs/common';
@Injectable()
export class SkillEvaluatorService {
  evaluate(scenario: string, answer: string) { return { scenario, answer: answer.trim(), score: null as number | null, evaluated: false }; }
}

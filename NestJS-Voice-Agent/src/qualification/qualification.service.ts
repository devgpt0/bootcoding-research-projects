import { Injectable } from '@nestjs/common';
import { QualificationEvaluatorService } from './qualification-evaluator.service';
@Injectable()
export class QualificationService {
  constructor(private readonly evaluator: QualificationEvaluatorService) {}
  getQuestionTopics(): string[] { return ['availability', 'experience', 'work-eligibility']; }
  evaluateResponse(topic: string, response: string) { return this.evaluator.evaluate(topic, response); }
}

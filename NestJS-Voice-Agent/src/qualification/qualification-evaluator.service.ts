import { Injectable } from '@nestjs/common';
@Injectable()
export class QualificationEvaluatorService {
  evaluate(topic: string, response: string) {
    const normalized = response.trim();
    return { topic, response: normalized, captured: normalized.length > 0, score: null as number | null, note: 'Automated evaluation is not configured.' };
  }
}

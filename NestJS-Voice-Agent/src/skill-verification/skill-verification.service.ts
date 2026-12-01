import { Injectable } from '@nestjs/common';
import { ScenarioGeneratorService } from './scenario-generator.service';
import { SkillEvaluatorService } from './skill-evaluator.service';
@Injectable()
export class SkillVerificationService {
  constructor(private readonly scenarios: ScenarioGeneratorService, private readonly evaluator: SkillEvaluatorService) {}
  createScenario(role: string) { return this.scenarios.create(role); }
  evaluateAnswer(scenario: string, answer: string) { return this.evaluator.evaluate(scenario, answer); }
}

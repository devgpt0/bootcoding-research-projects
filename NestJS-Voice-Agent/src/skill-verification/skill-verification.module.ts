import { Module } from '@nestjs/common';
import { ScenarioGeneratorService } from './scenario-generator.service';
import { SkillEvaluatorService } from './skill-evaluator.service';
import { SkillVerificationService } from './skill-verification.service';
@Module({ providers: [SkillVerificationService, ScenarioGeneratorService, SkillEvaluatorService], exports: [SkillVerificationService] })
export class SkillVerificationModule {}

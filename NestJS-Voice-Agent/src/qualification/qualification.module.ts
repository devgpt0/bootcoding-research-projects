import { Module } from '@nestjs/common';
import { QualificationEvaluatorService } from './qualification-evaluator.service';
import { QualificationService } from './qualification.service';
@Module({ providers: [QualificationService, QualificationEvaluatorService], exports: [QualificationService, QualificationEvaluatorService] })
export class QualificationModule {}

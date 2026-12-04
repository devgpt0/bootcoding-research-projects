import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { CandidateFlowModule } from './candidate-flow.module';
import { CandidatesModule } from './candidates.module';

@Module({
  imports: [DatabaseModule, CandidatesModule, CandidateFlowModule],
})
export class AppModule {}

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Candidate } from './candidate.entity';

@Injectable()
export class CandidatesService {
  constructor(
    @InjectRepository(Candidate)
    private readonly candidates: Repository<Candidate>,
  ) {}

  create(name: string, phoneNumber: string) {
    const candidate = this.candidates.create({ name, phoneNumber });
    return this.candidates.save(candidate);
  }

  findAll() {
    return this.candidates.find();
  }
}

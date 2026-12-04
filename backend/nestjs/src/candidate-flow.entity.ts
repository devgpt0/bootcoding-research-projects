import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Candidate } from './candidate.entity';

@Entity('candidate_flows')
@Index('ix_candidate_flows_candidate_id', ['candidateId'])
@Index('ix_candidate_flows_phone_number', ['phoneNumber'])
@Index('ix_candidate_flows_session_token', ['sessionToken'], { unique: true })
@Index('ix_candidate_flows_status', ['status'])
export class CandidateFlow {
  @PrimaryGeneratedColumn({ type: 'integer' })
  id!: number;

  @Column({ name: 'candidate_id', type: 'integer', nullable: false })
  candidateId!: number;

  @ManyToOne(() => Candidate, { nullable: false })
  @JoinColumn({ name: 'candidate_id', referencedColumnName: 'id' })
  candidate!: Candidate;

  @Column({ name: 'phone_number', type: 'varchar', nullable: false })
  phoneNumber!: string;

  @Column({ name: 'session_token', type: 'varchar', length: 96, nullable: true })
  sessionToken!: string | null;

  @Column({ type: 'varchar', length: 32, nullable: false, default: 'otp_pending' })
  status!: string;

  @Column({ type: 'varchar', length: 8, nullable: true })
  language!: string | null;

  @Column({ type: 'boolean', nullable: true })
  interested!: boolean | null;

  @Column({ type: 'boolean', nullable: false, default: false })
  consent_given!: boolean;

  @Column({ type: 'text', nullable: true })
  answers_json!: string | null;

  @Column({ type: 'integer', nullable: true })
  score!: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  otp_hash!: string | null;

  @Column({ type: 'datetime', nullable: true })
  otp_expires_at!: Date | null;

  @Column({ type: 'integer', nullable: false, default: 0 })
  otp_attempts!: number;

  @CreateDateColumn({ type: 'datetime', nullable: false })
  created_at!: Date;

  @UpdateDateColumn({ type: 'datetime', nullable: false })
  updated_at!: Date;
}

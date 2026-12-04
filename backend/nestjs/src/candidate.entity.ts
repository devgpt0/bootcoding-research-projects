import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('candidates')
@Index('ix_candidates_name', ['name'])
@Index('ix_candidates_phone_number', ['phoneNumber'])
export class Candidate {
  @PrimaryGeneratedColumn({ type: 'integer' })
  id!: number;

  @Column({ type: 'varchar', nullable: true })
  name!: string | null;

  @Column({ name: 'phone_number', type: 'varchar', nullable: true })
  phoneNumber!: string | null;
}

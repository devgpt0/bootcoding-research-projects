import { IsOptional, IsString, MaxLength } from 'class-validator';

export class VoiceStartDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  role?: string;
}

export class VoiceAudioDto {
  @IsString()
  audio!: string;
}

import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class VoiceStartDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  role?: string;

  @IsOptional()
  @IsIn(['en', 'hi', 'mr'])
  language?: 'en' | 'hi' | 'mr';

  @IsOptional()
  @IsString()
  @MaxLength(400)
  question?: string;
}

export class VoiceAudioDto {
  @IsString()
  audio!: string;
}

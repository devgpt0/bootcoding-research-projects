
import {
  IsString,
  MaxLength,
  MinLength,
  Matches,
} from 'class-validator';

export class ChatRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Matches(/\S/, {
    message: 'Message must not contain only whitespace.',
  })
  message!: string;
}

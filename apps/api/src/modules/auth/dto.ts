import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { EMAIL_MAX_LENGTH, OTP_CODE_LENGTH, OTP_CODE_PATTERN } from '@rnp/shared';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RequestOtpDto {
  @ApiProperty({ example: 'asha@example.com' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email!: string;
}

export class VerifyOtpDto {
  @ApiProperty({ example: 'asha@example.com' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email!: string;

  @ApiProperty({ example: '042917', description: '6-digit code from the email' })
  @Transform(trim)
  @IsString()
  @Matches(OTP_CODE_PATTERN, { message: `code must be ${OTP_CODE_LENGTH} digits` })
  code!: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { UserStatus } from '../../generated/prisma/enums.js';
import { PageQueryDto } from '../http/pagination.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Trims strings and turns an empty string into null, so a field can be cleared. */
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export const SUPPORTED_LOCALES = ['en', 'hi', 'gu', 'mr', 'ta', 'te', 'kn', 'bn'] as const;

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Asha Mehta' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ enum: SUPPORTED_LOCALES })
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/)
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: 'Purchase Manager', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(120)
  designation?: string | null;

  @ApiPropertyOptional({ description: 'Id from GET /v1/master/lookups', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  cityId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(1000)
  bio?: string | null;

  @ApiPropertyOptional({
    example: '+919800000000',
    description: 'International format. Optional contact field; not used for login.',
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/[\s()-]/g, '') || null : value,
  )
  @ValidateIf((_o, value) => value !== null)
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'phone must be in international format, e.g. +919800000000',
  })
  phone?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['English', 'Gujarati'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(40, { each: true })
  languages?: string[];

  @ApiPropertyOptional({ description: 'Hide me from public leaderboards' })
  @IsOptional()
  @IsBoolean()
  leaderboardOptOut?: boolean;

  @ApiPropertyOptional({ description: 'Send notification emails (sign-in codes are always sent)' })
  @IsOptional()
  @IsBoolean()
  emailNotifications?: boolean;
}

export class EraseAccountDto {
  @ApiProperty({ description: 'The email address of the account, typed again to confirm' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  confirmEmail!: string;
}

export class UserSearchDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Matches email or full name' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ example: 'ADMIN', description: 'Only users with this role' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  role?: string;
}

export class SetVerifiedDto {
  @ApiProperty({ description: 'true marks the member as verified; false removes the mark' })
  @IsBoolean()
  verified!: boolean;
}

export class CreateUserDto {
  @ApiProperty({ example: 'new.admin@example.com' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiPropertyOptional({ example: 'Ravi Shah' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ description: 'Extra global role to grant, for example ADMIN' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z_]{2,40}$/)
  roleKey?: string;
}

export class SetStatusDto {
  @ApiProperty({ enum: UserStatus })
  @IsEnum(UserStatus)
  status!: UserStatus;

  @ApiPropertyOptional({ description: 'Reason recorded in the audit log' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class GrantRoleDto {
  @ApiProperty({ example: 'ADMIN' })
  @IsString()
  @Matches(/^[A-Z_]{2,40}$/)
  roleKey!: string;
}

export class SetRolePermissionsDto {
  @ApiProperty({ type: [String], example: ['user.read', 'user.manage'] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Matches(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/, { each: true })
  permissionKeys!: string[];
}

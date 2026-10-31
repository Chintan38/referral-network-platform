import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserStatus } from '../../generated/prisma/enums.js';
import { PageQueryDto } from '../http/pagination.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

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

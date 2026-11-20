import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  LOOKUP_KINDS,
  MEMBERSHIP_STATUSES,
  type LookupKind,
  type MembershipStatusValue,
} from '@rnp/shared';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../core/index.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value;

export class CompanySearchQueryDto {
  @ApiProperty({ example: 'larsen toubro', description: 'Company name or alias, 2+ characters' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  q!: string;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(25)
  limit?: number;
}

export class CreateCompanyDto {
  @ApiProperty({ example: 'Larsen & Toubro' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: ['L&T', 'LnT'], description: 'Other spellings' })
  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(120, { each: true })
  aliases?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  industryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ example: 'https://www.larsentoubro.com' })
  @IsOptional()
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(255)
  website?: string;
}

export class AddAliasDto {
  @ApiProperty({ example: 'L and T' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  alias!: string;
}

const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export class AddMyCompanyDto {
  @ApiPropertyOptional({ description: 'Company chosen from GET /v1/master/companies' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ example: 'Shah Engineering Works', description: 'When not in the list' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Founder' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  designation?: string;

  @ApiPropertyOptional({ description: 'Show this company on your profile' })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class UpdateMyCompanyDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(120)
  designation?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class RequestMembershipDto {
  @ApiProperty()
  @IsUUID()
  groupId!: string;

  @ApiPropertyOptional({ description: 'A chapter from GET /v1/master/groups' })
  @IsOptional()
  @IsUUID()
  chapterId?: string;

  @ApiPropertyOptional({
    example: 'BNI Vadodara Titans',
    description: 'A chapter that is not listed yet; give cityId too',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  chapterName?: string;

  @ApiPropertyOptional({ description: 'City of the new chapter' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ example: 'BNI-12345' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  memberNumber?: string;

  @ApiPropertyOptional({ example: 2019 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  joinYear?: number;
}

export class MembershipReviewQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: MEMBERSHIP_STATUSES, default: 'PENDING' })
  @IsOptional()
  @IsIn(MEMBERSHIP_STATUSES)
  status?: MembershipStatusValue;
}

export class ReviewMembershipDto {
  @ApiPropertyOptional({ description: 'Recorded in the audit log' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class SuggestCompanyDto {
  @ApiProperty({ example: 'Shah Engineering Works' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;
}

export class SetCategoriesDto {
  @ApiProperty({ type: [String], description: 'Business categories from GET /v1/master/lookups' })
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  categoryIds!: string[];
}

export class CreateGroupDto {
  @ApiProperty({ example: 'Saturday Business Club' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'https://example.org' })
  @IsOptional()
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(255)
  website?: string;
}

export class CreateChapterDto {
  @ApiProperty()
  @IsUUID()
  cityId!: string;

  @ApiProperty({ example: 'BNI Vadodara Titans' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;
}

export class CreateCategoryDto {
  @ApiProperty({ example: 'Dental Clinics' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;
}

export class CompanyAdminQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Name or alias' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Only companies not verified yet' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  unverified?: boolean;
}

export class UpdateCompanyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  industryId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  cityId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(255)
  website?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;
}

export class MergeCompanyDto {
  @ApiProperty({ description: 'The company that stays' })
  @IsUUID()
  intoId!: string;
}

export class LookupKindParam {
  @ApiProperty({ enum: LOOKUP_KINDS })
  @IsIn(LOOKUP_KINDS)
  kind!: LookupKind;

  /** Present on routes for one entry (/lookups/:kind/:id). */
  @IsOptional()
  @IsUUID()
  id?: string;
}

export class LookupInputDto {
  @ApiProperty({ example: 'Hospitality' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ description: 'Seniority levels only: higher is more senior' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  rank?: number;

  @ApiPropertyOptional({ description: 'Cities only', example: 'Gujarat' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  state?: string;
}

export class LookupRenameDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;
}

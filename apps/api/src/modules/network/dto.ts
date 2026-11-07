import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ASK_STATUSES,
  ASK_VISIBILITIES,
  CONNECTION_VISIBILITIES,
  MATCH_STATUSES,
  OUTCOMES,
  URGENCIES,
  type AskStatus,
  type AskVisibility,
  type ConnectionVisibility,
  type MatchStatus,
  type Outcome,
  type Urgency,
} from '@rnp/shared';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../core/index.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;

export class CreateConnectionDto {
  @ApiProperty({ description: 'Company from GET /v1/master/companies' })
  @IsUUID()
  companyId!: string;

  @ApiPropertyOptional({ description: 'Department from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ description: 'Seniority level from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  seniorityLevelId?: string;

  @ApiPropertyOptional({ example: 'Purchase Manager', description: 'Their job title' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  designation?: string;

  @ApiPropertyOptional({ description: 'Company location (city) from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ example: 'Plot 12, GIDC Makarpura, Vadodara 390010' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ example: 'Hazira plant', description: 'Plant or branch they work at' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  branch?: string;

  @ApiPropertyOptional({ description: 'Business category from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 80 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(80)
  yearsKnown?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, default: 3 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  relationshipStrength?: number;

  @ApiPropertyOptional({ description: 'Private notes, visible only to you' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ enum: CONNECTION_VISIBILITIES, default: 'MATCHING' })
  @IsOptional()
  @IsIn(CONNECTION_VISIBILITIES)
  visibility?: ConnectionVisibility;

  @ApiPropertyOptional({
    description: 'Optional. Stored encrypted; shown back to you only, never to anyone else.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  contactName?: string;

  @ApiPropertyOptional({ description: 'Optional. Stored encrypted and never shown again.' })
  @IsOptional()
  @Transform(trim)
  @Matches(PHONE, { message: 'contactPhone must be a phone number' })
  contactPhone?: string;

  @ApiPropertyOptional({
    description:
      'Required (true) when a contact name or phone is given: you confirm the person agreed to you storing their details.',
  })
  @IsOptional()
  @IsBoolean()
  contactConsent?: boolean;

  @ApiPropertyOptional({
    description:
      'List this person on the public Browse page (name, company, category); needs listingConsent',
  })
  @IsOptional()
  @IsBoolean()
  listInBrowse?: boolean;

  @ApiPropertyOptional({ description: 'The person agreed to be listed publicly in Browse' })
  @IsOptional()
  @IsBoolean()
  listingConsent?: boolean;
}

export class UpdateConnectionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  departmentId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  seniorityLevelId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(120)
  designation?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  cityId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(120)
  branch?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(80)
  yearsKnown?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  relationshipStrength?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiPropertyOptional({ enum: CONNECTION_VISIBILITIES })
  @IsOptional()
  @IsIn(CONNECTION_VISIBILITIES)
  visibility?: ConnectionVisibility;

  @ApiPropertyOptional({ nullable: true, description: 'null removes the stored name' })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  contactName?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'null removes the stored phone' })
  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_o, value) => value !== null)
  @Matches(PHONE, { message: 'contactPhone must be a phone number' })
  contactPhone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  contactConsent?: boolean;

  @ApiPropertyOptional({
    description:
      'List this person on the public Browse page (name, company, category); needs listingConsent',
  })
  @IsOptional()
  @IsBoolean()
  listInBrowse?: boolean;

  @ApiPropertyOptional({ description: 'The person agreed to be listed publicly in Browse' })
  @IsOptional()
  @IsBoolean()
  listingConsent?: boolean;
}

export class ConnectionListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Company, designation, branch, address or notes' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Only connections in this business category' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class CreateAskDto {
  @ApiPropertyOptional({
    description:
      'Target company from GET /v1/master/companies. Give a company, a category or both.',
  })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ description: 'Business category from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ description: 'City; omit for any city' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ description: 'Target department; omit for any department' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ description: 'Minimum seniority level; omit for any level' })
  @IsOptional()
  @IsUUID()
  minSeniorityLevelId?: string;

  @ApiProperty({ example: 'We supply industrial valves and want to be considered as a vendor.' })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  purpose!: string;

  @ApiPropertyOptional({
    enum: URGENCIES,
    default: 3,
    description: '1 = whenever possible, 3 = normal, 5 = very urgent',
  })
  @IsOptional()
  @Type(() => Number)
  @IsIn(URGENCIES)
  urgency?: Urgency;

  @ApiPropertyOptional({ description: 'Days until the ask expires (default from settings)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  expiresInDays?: number;

  @ApiPropertyOptional({ enum: ASK_VISIBILITIES, default: 'NETWORK' })
  @IsOptional()
  @IsIn(ASK_VISIBILITIES)
  visibility?: AskVisibility;
}

export class AskListQueryDto {
  @ApiPropertyOptional({ enum: ASK_STATUSES })
  @IsOptional()
  @IsIn(ASK_STATUSES)
  status?: AskStatus;
}

export class PublicAskSearchDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Company name or words from the purpose' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ description: 'Only asks by verified members of this business group' })
  @IsOptional()
  @IsUUID()
  groupId?: string;
}

export class MatchListQueryDto {
  @ApiPropertyOptional({ enum: MATCH_STATUSES })
  @IsOptional()
  @IsIn(MATCH_STATUSES)
  status?: MatchStatus;
}

export class DeclineMatchDto {
  @ApiPropertyOptional({ description: 'Kept private; never shown to the asker' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class SendMessageDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

export class MessagesQueryDto {
  @ApiPropertyOptional({ description: 'Only messages created after this time (ISO 8601)' })
  @IsOptional()
  @IsISO8601()
  after?: string;
}

export class OutcomeDto {
  @ApiProperty({ enum: OUTCOMES })
  @IsIn(OUTCOMES)
  outcome!: Outcome;

  @ApiPropertyOptional({ description: 'Deal value in rupees, for closed business' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2_000_000_000)
  dealValue?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  feedback?: string;
}

export class MagicAskDto {
  @ApiPropertyOptional({ example: 'Purchase manager or above at L&T' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  query?: string;

  @ApiPropertyOptional({ description: 'Company picked from autocomplete (overrides the text)' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  minSeniorityLevelId?: string;
}

export class ClaimMagicAskDto {
  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(100)
  token!: string;

  @ApiPropertyOptional({ description: 'Purpose for the ask; a default is used when omitted' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  purpose?: string;
}

export class BrowseRequestDto {
  @ApiProperty({ example: 'We supply medical shelving and would like to meet the owner.' })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  purpose!: string;
}

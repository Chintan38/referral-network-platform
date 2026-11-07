import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  CurrentUser,
  ModuleScope,
  Public,
  ReqMeta,
  RequirePermission,
  type AuthUser,
  type RequestMeta,
} from '../../core/index.js';
import { TESTIMONIALS_MODULE_KEY, testimonialsPermissions } from './testimonials.manifest.js';
import { TestimonialsService } from './testimonials.service.js';

class CreateTestimonialDto {
  @ApiProperty()
  @IsUUID()
  introductionId!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiProperty({ example: 'Hari introduced us to the purchase head within a week.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  text!: string;

  @ApiPropertyOptional({ description: 'Deal value in rupees' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2_000_000_000)
  dealValue?: number;
}

class FeaturedQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  featured?: boolean;
}

class FeatureDto {
  @ApiProperty()
  @IsBoolean()
  featured!: boolean;
}

@ApiTags('testimonials')
@ApiBearerAuth()
@ModuleScope(TESTIMONIALS_MODULE_KEY)
@Controller()
export class TestimonialsController {
  constructor(private readonly testimonials: TestimonialsService) {}

  @Post('testimonials')
  create(@CurrentUser() user: AuthUser, @Body() body: CreateTestimonialDto) {
    return this.testimonials.create(user.userId, body);
  }

  @Get('testimonials/received')
  async received(@CurrentUser() user: AuthUser) {
    return { items: await this.testimonials.received(user.userId) };
  }

  @Get('testimonials/written')
  async written(@CurrentUser() user: AuthUser) {
    return { items: await this.testimonials.written(user.userId) };
  }

  @Post('testimonials/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.testimonials.review(user.userId, id, 'APPROVED');
  }

  @Post('testimonials/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.testimonials.review(user.userId, id, 'REJECTED');
  }

  @Get('people/:id/testimonials')
  about(@Param('id', ParseUUIDPipe) id: string) {
    return this.testimonials.about(id);
  }
}

@ApiTags('testimonials')
@ModuleScope(TESTIMONIALS_MODULE_KEY)
@Controller('public/testimonials')
export class PublicTestimonialsController {
  constructor(private readonly testimonials: TestimonialsService) {}

  @Public()
  @Get('featured')
  async featured() {
    return { items: await this.testimonials.featured() };
  }
}

@ApiTags('admin: testimonials')
@ApiBearerAuth()
@ModuleScope(TESTIMONIALS_MODULE_KEY)
@Controller('admin/testimonials')
export class AdminTestimonialsController {
  constructor(private readonly testimonials: TestimonialsService) {}

  @RequirePermission(testimonialsPermissions.moderate)
  @Get()
  async list(@Query() query: FeaturedQueryDto) {
    return { items: await this.testimonials.listForAdmin(query.featured) };
  }

  @RequirePermission(testimonialsPermissions.moderate)
  @Post(':id/feature')
  @HttpCode(HttpStatus.OK)
  feature(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: FeatureDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.testimonials.setFeatured(id, body.featured, actor.userId, meta);
  }
}

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  BOOST_PACK_KEY,
  ORDER_ITEM_TYPES,
  ORDER_STATUSES,
  type BillingOverview,
  type OrderItemType,
  type OrderStatus,
} from '@rnp/shared';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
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
import type { Request, Response } from 'express';
import {
  CurrentUser,
  ImageUpload,
  ModuleScope,
  Public,
  RequirePermission,
  SettingsService,
  type AuthUser,
  type UploadedImageFile,
} from '../../core/index.js';
import { CouponsService } from './coupons.service.js';
import { CreditsService } from './credits.service.js';
import { RevenueService } from './revenue.service.js';
import { InvoicesService } from './invoices.service.js';
import { OrdersService } from './orders.service.js';
import {
  PAYMENTS_MODULE_KEY,
  paymentsPermissions as P,
  paymentsSettings as S,
} from './payments.manifest.js';
import { PlansService } from './plans.service.js';
import { PaymentProviderRegistry } from './providers/provider.js';
import { SubscriptionsService } from './subscriptions.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class QuoteDto {
  @ApiPropertyOptional({ enum: ORDER_ITEM_TYPES, default: 'PLAN' })
  @IsOptional()
  @IsIn(ORDER_ITEM_TYPES)
  itemType?: OrderItemType;

  @ApiPropertyOptional({ description: 'Plan key, card order id or "boost-pack"' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  itemKey?: string;

  @ApiPropertyOptional({ example: 'pro-monthly', description: 'Same as itemKey for plans' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  planKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  couponCode?: string;

  @ApiPropertyOptional({
    description: 'GST state code of the buyer (place of supply)',
    example: '24',
  })
  @IsOptional()
  @Matches(/^[0-9]{2}$/)
  state?: string;
}

class PlanKeyDto {
  @ApiProperty({ example: 'pro-monthly' })
  @IsString()
  @MaxLength(40)
  planKey!: string;
}

class RazorpayVerifyDto {
  @ApiProperty()
  @IsString()
  @MaxLength(60)
  razorpayOrderId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(60)
  razorpayPaymentId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  razorpaySignature!: string;
}

class ReasonDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

class OrdersQueryDto {
  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;
}

class RevenueQueryDto {
  @ApiPropertyOptional({ example: '2026-04-01' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2027-03-31' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

class GrantDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(40)
  planKey!: string;

  @ApiProperty({ description: 'Days the plan lasts; null for no end', nullable: true })
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(3650)
  days!: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;
}

@ApiTags('plans')
@ModuleScope(PAYMENTS_MODULE_KEY)
@Controller('public/plans')
export class PublicPlansController {
  constructor(private readonly plans: PlansService) {}

  @Public()
  @Get()
  async list() {
    return { items: await this.plans.list({ publicOnly: true }) };
  }
}

@ApiTags('billing')
@ApiBearerAuth()
@ModuleScope(PAYMENTS_MODULE_KEY)
@Controller('billing/me')
export class BillingController {
  constructor(
    private readonly credits: CreditsService,
    private readonly settings: SettingsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly plans: PlansService,
    private readonly orders: OrdersService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get()
  async overview(@CurrentUser() user: AuthUser): Promise<BillingOverview> {
    const [current, plans, trialAvailable, orders, boost, packCredits, packPrice] =
      await Promise.all([
        this.subscriptions.current(user.userId),
        this.plans.list({ publicOnly: true }),
        this.subscriptions.trialsAvailable(user.userId),
        this.orders.listFor(user.userId),
        this.credits.balance(user.userId, 'BOOST'),
        this.settings.getNumber(S.boostPackCredits),
        this.settings.getNumber(S.boostPackPricePaise),
      ]);
    return {
      current,
      plans,
      trialAvailable,
      orders,
      credits: { boost: boost },
      boostPack:
        packCredits > 0 && packPrice > 0
          ? { key: BOOST_PACK_KEY, credits: packCredits, pricePaise: packPrice }
          : null,
    };
  }

  @Post('trial')
  trial(@CurrentUser() user: AuthUser, @Body() body: PlanKeyDto) {
    return this.subscriptions.startTrial(user.userId, body.planKey);
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser) {
    return this.subscriptions.setCancelAtPeriodEnd(user.userId, true);
  }

  @Post('resume')
  @HttpCode(HttpStatus.OK)
  resume(@CurrentUser() user: AuthUser) {
    return this.subscriptions.setCancelAtPeriodEnd(user.userId, false);
  }

  @Get('invoices')
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.invoices.listFor(user.userId) };
  }

  @Get('invoices/:id/pdf')
  async pdf(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { number, pdf } = await this.invoices.pdf(id, user.userId);
    sendPdf(res, number, pdf);
  }
}

function sendPdf(res: Response, number: string, pdf: Buffer): void {
  res.setHeader('content-type', 'application/pdf');
  res.setHeader('content-disposition', `attachment; filename="${number.replace(/\//g, '-')}.pdf"`);
  res.setHeader('content-length', String(pdf.length));
  res.end(pdf);
}

@ApiTags('payments')
@ApiBearerAuth()
@ModuleScope(PAYMENTS_MODULE_KEY)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly orders: OrdersService) {}

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  quote(@CurrentUser() user: AuthUser, @Body() body: QuoteDto) {
    return this.orders.quote(user.userId, body);
  }

  /** Body: { itemType: "PLAN", planKey, couponCode?, billing: { name, gstin?, state, address? }, provider }. */
  @Post('orders')
  checkout(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.orders.checkout(user.userId, body);
  }

  @Get('orders/:id')
  one(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.mine(user.userId, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.cancel(user.userId, id);
  }

  /** Body: { method: BANK_TRANSFER | UPI | CASH | CHEQUE, reference, screenshotFileId?, note? }. */
  @Post('orders/:id/manual')
  @HttpCode(HttpStatus.OK)
  manual(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.orders.submitManual(user.userId, id, body);
  }

  @Post('orders/:id/razorpay/verify')
  @HttpCode(HttpStatus.OK)
  verify(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RazorpayVerifyDto,
  ) {
    return this.orders.razorpayVerify(user.userId, id, body);
  }

  @Post('uploads')
  @ImageUpload()
  upload(@UploadedFile() file: UploadedImageFile) {
    return this.orders.uploadScreenshot(file);
  }
}

@ApiTags('payments')
@ModuleScope(PAYMENTS_MODULE_KEY)
@Controller('public/payments')
export class PaymentWebhooksController {
  constructor(private readonly orders: OrdersService) {}

  /** Payment notifications for payment-provider plugins. */
  @Public()
  @Post('providers/:key/callback')
  @HttpCode(HttpStatus.OK)
  providerCallback(
    @Param('key') key: string,
    @Req() req: RawBodyRequest<Request>,
    @Query() query: Record<string, string>,
  ) {
    const headers = Object.fromEntries(
      Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]),
    );
    return this.orders.providerCallback(key, { headers, rawBody: req.rawBody, query });
  }

  @Public()
  @Post('razorpay/webhook')
  @HttpCode(HttpStatus.OK)
  razorpay(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature?: string,
  ) {
    return this.orders.razorpayWebhook(req.rawBody, signature);
  }
}

@ApiTags('admin: payments')
@ApiBearerAuth()
@ModuleScope(PAYMENTS_MODULE_KEY)
@Controller('admin')
export class AdminPaymentsController {
  constructor(
    private readonly revenue: RevenueService,
    private readonly orders: OrdersService,
    private readonly invoices: InvoicesService,
    private readonly plans: PlansService,
    private readonly coupons: CouponsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly providers: PaymentProviderRegistry,
  ) {}

  @Get('payments/orders')
  @RequirePermission(P.approve)
  async list(@Query() query: OrdersQueryDto) {
    return { items: await this.orders.adminList(query.status) };
  }

  @Get('payments/orders/:id')
  @RequirePermission(P.approve)
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.adminOne(id);
  }

  @Post('payments/payments/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(P.approve)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.approve(user.userId, id);
  }

  @Post('payments/payments/:id/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(P.approve)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.orders.reject(user.userId, id, body.reason);
  }

  @Get('payments/invoices/:id/pdf')
  @RequirePermission(P.approve)
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const { number, pdf } = await this.invoices.pdf(id, null);
    sendPdf(res, number, pdf);
  }

  @Post('payments/orders/:id/refund')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(P.manage)
  refund(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.orders.refund(user.userId, id, body.reason);
  }

  @Get('payments/providers')
  @RequirePermission(P.manage)
  async providerStatus() {
    return {
      items: await Promise.all(
        this.providers.all().map(async (p) => ({
          key: p.key,
          label: p.label,
          description: p.description,
          available: await p.available(),
        })),
      ),
    };
  }

  @Get('payments/revenue')
  @RequirePermission(P.manage)
  revenueReport(@Query() query: RevenueQueryDto) {
    return this.revenue.report(this.revenue.range(query.from, query.to));
  }

  @Get('payments/revenue/export')
  @RequirePermission(P.manage)
  async revenueExport(@Query() query: RevenueQueryDto, @Res() res: Response): Promise<void> {
    const range = this.revenue.range(query.from, query.to);
    const csv = await this.revenue.csv(range);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader(
      'content-disposition',
      `attachment; filename="revenue-${range.from}-to-${range.to}.csv"`,
    );
    res.end(csv);
  }

  @Get('plans')
  @RequirePermission(P.manage)
  async allPlans() {
    return { items: await this.plans.list() };
  }

  @Post('plans')
  @RequirePermission(P.manage)
  createPlan(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.plans.create(user.userId, body);
  }

  @Patch('plans/:id')
  @RequirePermission(P.manage)
  updatePlan(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.plans.update(user.userId, id, body);
  }

  @Get('coupons')
  @RequirePermission(P.manage)
  async allCoupons() {
    return { items: await this.coupons.list() };
  }

  @Post('coupons')
  @RequirePermission(P.manage)
  createCoupon(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.coupons.create(user.userId, body);
  }

  @Patch('coupons/:id')
  @RequirePermission(P.manage)
  updateCoupon(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.coupons.update(user.userId, id, body);
  }

  @Get('coupons/:id/redemptions')
  @RequirePermission(P.manage)
  async redemptions(@Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.coupons.redemptions(id) };
  }

  @Post('subscriptions/grant')
  @RequirePermission(P.manage)
  grant(@CurrentUser() user: AuthUser, @Body() body: GrantDto) {
    return this.subscriptions.grant(user.userId, body);
  }
}

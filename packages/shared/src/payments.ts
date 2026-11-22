/**
 * Payments: plans, subscriptions, coupons, orders, payments and GST invoices.
 * Prices are stored in paise and EXCLUDE GST; GST is added at checkout.
 */

import { z } from 'zod';
import type { PersonSummary } from './people.js';

/** GST state codes (first two digits of a GSTIN). */
export const INDIAN_STATES: Array<{ code: string; name: string }> = [
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '18', name: 'Assam' },
  { code: '10', name: 'Bihar' },
  { code: '04', name: 'Chandigarh' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '07', name: 'Delhi' },
  { code: '30', name: 'Goa' },
  { code: '24', name: 'Gujarat' },
  { code: '06', name: 'Haryana' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '20', name: 'Jharkhand' },
  { code: '29', name: 'Karnataka' },
  { code: '32', name: 'Kerala' },
  { code: '38', name: 'Ladakh' },
  { code: '31', name: 'Lakshadweep' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '27', name: 'Maharashtra' },
  { code: '14', name: 'Manipur' },
  { code: '17', name: 'Meghalaya' },
  { code: '15', name: 'Mizoram' },
  { code: '13', name: 'Nagaland' },
  { code: '21', name: 'Odisha' },
  { code: '34', name: 'Puducherry' },
  { code: '03', name: 'Punjab' },
  { code: '08', name: 'Rajasthan' },
  { code: '11', name: 'Sikkim' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '36', name: 'Telangana' },
  { code: '16', name: 'Tripura' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '19', name: 'West Bengal' },
];

export function stateName(code: string | null | undefined): string | null {
  return INDIAN_STATES.find((s) => s.code === code)?.name ?? null;
}

/** GSTIN: state code, PAN, entity number, Z, checksum character. */
export const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/* ------------------------------------------------------------------------------------------ */
/* Plans                                                                                       */
/* ------------------------------------------------------------------------------------------ */

export const PLAN_INTERVALS = ['NONE', 'MONTH', 'YEAR'] as const;
export type PlanInterval = (typeof PLAN_INTERVALS)[number];

export const PLAN_INTERVAL_LABELS: Record<PlanInterval, string> = {
  NONE: 'free forever',
  MONTH: 'per month',
  YEAR: 'per year',
};

/** Features a plan can unlock. Modules check them through the plan entitlements contract. */
export const PLAN_FEATURES = [
  { key: 'cards.pro', label: 'Premium card themes, full design editing and custom CSS' },
  { key: 'asks.boost', label: 'Boost Asks to the top of matching' },
  { key: 'analytics.weekly', label: 'Weekly analytics email report' },
] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number]['key'];

export const planLimitsSchema = z.object({
  /** Asks a member may post per calendar month; null = no limit. */
  asksPerMonth: z.number().int().min(0).nullable(),
  /** Saved card themes (My Themes). */
  myThemes: z.number().int().min(0).max(100),
  /** Boost credits granted each billing period. */
  boostCredits: z.number().int().min(0).max(1000),
});
export type PlanLimits = z.infer<typeof planLimitsSchema>;

export const planInputSchema = z
  .object({
    key: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase words joined by hyphens')
      .max(40),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(300).default(''),
    tier: z.string().regex(/^[a-z0-9-]{2,20}$/),
    interval: z.enum(PLAN_INTERVALS),
    /** Paise, excluding GST. */
    pricePaise: z.number().int().min(0).max(100_000_000),
    features: z.array(z.string().max(60)).max(20),
    limits: planLimitsSchema,
    trialDays: z.number().int().min(0).max(90),
    isPublic: z.boolean(),
    isActive: z.boolean(),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .superRefine((plan, ctx) => {
    if (plan.interval === 'NONE' && plan.pricePaise > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['pricePaise'],
        message: 'a plan without a billing period is free',
      });
    }
    if (plan.interval !== 'NONE' && plan.pricePaise === 0) {
      ctx.addIssue({ code: 'custom', path: ['pricePaise'], message: 'a paid plan needs a price' });
    }
  });
export type PlanInput = z.infer<typeof planInputSchema>;

export interface PlanView extends PlanInput {
  id: string;
}

/* ------------------------------------------------------------------------------------------ */
/* Subscriptions                                                                               */
/* ------------------------------------------------------------------------------------------ */

export const SUBSCRIPTION_STATUSES = ['TRIALING', 'ACTIVE', 'CANCELLED', 'EXPIRED'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_SOURCES = ['FREE', 'TRIAL', 'PURCHASE', 'ADMIN'] as const;
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];

export interface SubscriptionView {
  id: string;
  plan: PlanView;
  status: SubscriptionStatus;
  source: SubscriptionSource;
  startsAt: string;
  /** Null for plans without a billing period. */
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  note: string | null;
}

/** GET /v1/billing/me */
export interface BillingOverview {
  /** The plan in force now (the free plan when nothing else is). */
  current: SubscriptionView | null;
  /** Plans the member can buy or switch to. */
  plans: PlanView[];
  /** Trials the member has not used yet, by plan tier. */
  trialAvailable: string[];
  credits: { boost: number };
  /** Boost credits on sale, or null when not sold. */
  boostPack: { key: string; credits: number; pricePaise: number } | null;
  orders: OrderView[];
}

/* ------------------------------------------------------------------------------------------ */
/* Coupons                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export const COUPON_TYPES = ['PERCENT', 'FLAT'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const ORDER_ITEM_TYPES = ['PLAN', 'CARD_ORDER', 'CREDITS'] as const;
export type OrderItemType = (typeof ORDER_ITEM_TYPES)[number];

export const couponInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9_-]{2,29}$/, '3 to 30 letters, digits, - or _'),
    description: z.string().trim().max(200).default(''),
    type: z.enum(COUPON_TYPES),
    /** Percent (1–100) or paise off. */
    value: z.number().int().min(1),
    /** Total redemptions; null = unlimited. */
    maxRedemptions: z.number().int().min(1).nullable(),
    perUserLimit: z.number().int().min(1).max(100),
    validFrom: z.iso.datetime().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    /** Plan keys the coupon applies to; empty = all plans. */
    planKeys: z.array(z.string().max(40)).max(50),
    /** What the coupon may be used for. */
    appliesTo: z.array(z.enum(ORDER_ITEM_TYPES)).min(1),
    /** Order amount (paise, before GST) needed to use it. */
    minAmountPaise: z.number().int().min(0),
    isActive: z.boolean(),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'PERCENT' && c.value > 100) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'at most 100 percent' });
    }
    if (c.validFrom && c.expiresAt && c.expiresAt <= c.validFrom) {
      ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'must be after the start' });
    }
  });
export type CouponInput = z.infer<typeof couponInputSchema>;

export interface CouponView extends CouponInput {
  id: string;
  redemptions: number;
  /** Total discount given, paise. */
  discountGivenPaise: number;
  createdAt: string;
}

/** Discount in paise for an amount (before GST). */
export function couponDiscount(
  coupon: Pick<CouponInput, 'type' | 'value'>,
  amountPaise: number,
): number {
  const off =
    coupon.type === 'PERCENT' ? Math.round((amountPaise * coupon.value) / 100) : coupon.value;
  return Math.min(amountPaise, Math.max(0, off));
}

/* ------------------------------------------------------------------------------------------ */
/* Tax                                                                                         */
/* ------------------------------------------------------------------------------------------ */

export interface TaxBreakdown {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstRate: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  /** True when the buyer is in the seller's state (CGST + SGST), false for IGST. */
  intraState: boolean;
}

/**
 * GST on a price that excludes tax. Within the seller's state the rate is split equally into
 * CGST and SGST; for other states (or an unknown seller state) it is charged as IGST.
 */
export function gstBreakdown(input: {
  subtotalPaise: number;
  discountPaise: number;
  gstRate: number;
  sellerState: string | null;
  buyerState: string | null;
}): TaxBreakdown {
  const taxable = Math.max(0, input.subtotalPaise - input.discountPaise);
  const intraState = Boolean(input.sellerState && input.sellerState === input.buyerState);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (intraState) {
    cgst = Math.round((taxable * input.gstRate) / 200);
    sgst = cgst;
  } else {
    igst = Math.round((taxable * input.gstRate) / 100);
  }
  return {
    subtotalPaise: input.subtotalPaise,
    discountPaise: Math.min(input.discountPaise, input.subtotalPaise),
    taxablePaise: taxable,
    gstRate: input.gstRate,
    cgstPaise: cgst,
    sgstPaise: sgst,
    igstPaise: igst,
    totalPaise: taxable + cgst + sgst + igst,
    intraState,
  };
}

export function formatRupees(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}

/* ------------------------------------------------------------------------------------------ */
/* Checkout, orders and payments                                                               */
/* ------------------------------------------------------------------------------------------ */

export const billingDetailsSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    /** Optional, for business purchases (B2B invoice). */
    gstin: z.string().trim().toUpperCase().regex(GSTIN, 'a 15-character GSTIN').optional(),
    /** GST state code: the place of supply. */
    state: z.string().refine((code) => INDIAN_STATES.some((s) => s.code === code), 'a state'),
    address: z.string().trim().max(300).optional(),
  })
  .superRefine((b, ctx) => {
    if (b.gstin && b.gstin.slice(0, 2) !== b.state) {
      ctx.addIssue({
        code: 'custom',
        path: ['gstin'],
        message: 'the GSTIN belongs to another state',
      });
    }
  });
export type BillingDetails = z.infer<typeof billingDetailsSchema>;

export const checkoutSchema = z
  .object({
    itemType: z.enum(ORDER_ITEM_TYPES).default('PLAN'),
    /** Plan key, card order id or credit pack key. */
    itemKey: z.string().max(60).optional(),
    /** Same as itemKey for plans (kept for existing clients). */
    planKey: z.string().max(40).optional(),
    couponCode: z.string().trim().toUpperCase().max(30).optional(),
    billing: billingDetailsSchema,
    provider: z.string().max(40),
  })
  .refine((c) => Boolean(c.itemKey ?? c.planKey), {
    message: 'choose what to buy',
    path: ['itemKey'],
  });
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** POST /v1/payments/quote */
export interface QuoteView {
  item: { type: OrderItemType; key: string; name: string; description: string };
  tax: TaxBreakdown;
  coupon: { code: string; ok: boolean; message: string } | null;
  /** Providers the member can pay with for this amount. */
  providers: ProviderView[];
}

export interface ProviderView {
  key: string;
  label: string;
  description: string;
}

export const ORDER_STATUSES = [
  'PENDING',
  'AWAITING_APPROVAL',
  'PAID',
  'CANCELLED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Waiting for payment',
  AWAITING_APPROVAL: 'Payment being checked',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export const MANUAL_METHODS = ['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE'] as const;
export type ManualMethod = (typeof MANUAL_METHODS)[number];

export const MANUAL_METHOD_LABELS: Record<ManualMethod, string> = {
  BANK_TRANSFER: 'Bank transfer (NEFT/RTGS/IMPS)',
  UPI: 'UPI',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
};

export const PAYMENT_STATUSES = ['PENDING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'REFUNDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const manualPaymentSchema = z.object({
  method: z.enum(MANUAL_METHODS),
  reference: z.string().trim().min(3).max(80),
  screenshotFileId: z.uuid().optional(),
  note: z.string().trim().max(500).optional(),
});
export type ManualPaymentInput = z.infer<typeof manualPaymentSchema>;

export interface PaymentView {
  id: string;
  provider: string;
  method: string | null;
  amountPaise: number;
  status: PaymentStatus;
  reference: string | null;
  screenshotUrl: string | null;
  note: string | null;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

/** What the member does next for an order. */
export type NextAction =
  | { type: 'none' }
  | {
      type: 'manual';
      instructions: string;
      upi: { id: string; name: string; url: string } | null;
      methods: ManualMethod[];
    }
  | {
      type: 'razorpay';
      keyId: string;
      orderId: string;
      amountPaise: number;
      name: string;
      email: string | null;
    }
  /** Open the provider's payment page (payment-provider plugins). */
  | { type: 'redirect'; url: string };

export interface OrderView {
  id: string;
  number: string;
  itemType: OrderItemType;
  itemKey: string;
  description: string;
  status: OrderStatus;
  provider: string;
  tax: TaxBreakdown;
  couponCode: string | null;
  billing: BillingDetails;
  payments: PaymentView[];
  invoiceNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  next: NextAction;
}

export interface AdminOrderView extends OrderView {
  member: PersonSummary;
}

/** Item of GET /v1/billing/me/invoices */
export interface InvoiceView {
  id: string;
  number: string;
  orderNumber: string;
  issuedAt: string;
  totalPaise: number;
  description: string;
}

/* ------------------------------------------------------------------------------------------ */
/* Credits and revenue                                                                         */
/* ------------------------------------------------------------------------------------------ */

export const BOOST_PACK_KEY = 'boost-pack';

/** GET /v1/admin/payments/revenue — totals in paise; revenue counts when an order is paid. */
export interface RevenueReport {
  range: { from: string; to: string };
  totals: {
    orders: number;
    /** Paid including GST. */
    grossPaise: number;
    /** Revenue before GST (after discounts). */
    taxablePaise: number;
    gstPaise: number;
    discountPaise: number;
    refundedPaise: number;
    /** Taxable revenue minus refunds (before GST). */
    netPaise: number;
  };
  byItem: Array<{
    itemType: OrderItemType;
    itemKey: string;
    label: string;
    orders: number;
    taxablePaise: number;
    grossPaise: number;
  }>;
  byProvider: Array<{ provider: string; orders: number; grossPaise: number }>;
  monthly: Array<{ month: string; taxablePaise: number; gstPaise: number; refundedPaise: number }>;
  subscriptions: {
    activePaid: number;
    trialing: number;
    byPlan: Array<{ planKey: string; name: string; active: number }>;
    /** Monthly recurring revenue before GST: monthly prices plus a twelfth of yearly ones. */
    mrrPaise: number;
    newInRange: number;
    /** Paid plans that ended in the range without being renewed. */
    churnedInRange: number;
    /** Churned of paid plans active at the start of the range (0..1). */
    churnRate: number | null;
  };
}

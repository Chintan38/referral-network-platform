import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  planInputSchema,
  type PlanInput,
  type PlanInterval,
  type PlanLimits,
  type PlanView,
} from '@rnp/shared';
import { ApiError, AuditService, PRISMA, type Db } from '../../core/index.js';

/** Plans added by the seed when missing. Super Admins change them afterwards. */
export const DEFAULT_PLANS: PlanInput[] = [
  {
    key: 'free',
    name: 'Free',
    description: 'Basic card themes, one saved theme and up to 5 Asks a month.',
    tier: 'free',
    interval: 'NONE',
    pricePaise: 0,
    features: [],
    limits: { asksPerMonth: 5, myThemes: 1, boostCredits: 0 },
    trialDays: 0,
    isPublic: true,
    isActive: true,
    sortOrder: 0,
  },
  {
    key: 'pro-monthly',
    name: 'Pro (monthly)',
    description: 'Premium themes, full card design editing, unlimited Asks and boost credits.',
    tier: 'pro',
    interval: 'MONTH',
    pricePaise: 49_900,
    features: ['cards.pro', 'asks.boost', 'analytics.weekly'],
    limits: { asksPerMonth: null, myThemes: 20, boostCredits: 3 },
    trialDays: 14,
    isPublic: true,
    isActive: true,
    sortOrder: 10,
  },
  {
    key: 'pro-yearly',
    name: 'Pro (yearly)',
    description: 'Everything in Pro, billed once a year: two months free.',
    tier: 'pro',
    interval: 'YEAR',
    pricePaise: 499_900,
    features: ['cards.pro', 'asks.boost', 'analytics.weekly'],
    limits: { asksPerMonth: null, myThemes: 20, boostCredits: 40 },
    trialDays: 14,
    isPublic: true,
    isActive: true,
    sortOrder: 11,
  },
];

type PlanRow = {
  id: string;
  key: string;
  name: string;
  description: string;
  tier: string;
  interval: PlanInterval;
  pricePaise: number;
  features: unknown;
  limits: unknown;
  trialDays: number;
  isPublic: boolean;
  isActive: boolean;
  sortOrder: number;
};

export function toPlanView(row: PlanRow): PlanView {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    tier: row.tier,
    interval: row.interval,
    pricePaise: row.pricePaise,
    features: row.features as string[],
    limits: row.limits as PlanLimits,
    trialDays: row.trialDays,
    isPublic: row.isPublic,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}

/** Plans on sale. A plan's key never changes; old orders keep their price. */
@Injectable()
export class PlansService {
  private readonly logger = new Logger(PlansService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async seedDefaults(): Promise<number> {
    let created = 0;
    for (const plan of DEFAULT_PLANS) {
      const exists = await this.db.plan.findFirst({
        where: { key: plan.key, deletedAt: undefined },
      });
      if (exists) continue;
      await this.db.plan.create({
        data: { ...plan, features: plan.features, limits: plan.limits },
      });
      created += 1;
    }
    if (created) this.logger.log(`Plans added: ${created}`);
    return created;
  }

  async list(options: { publicOnly?: boolean } = {}): Promise<PlanView[]> {
    const rows = await this.db.plan.findMany({
      where: options.publicOnly ? { isPublic: true, isActive: true } : {},
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toPlanView);
  }

  async byKey(key: string, { activeOnly = true } = {}): Promise<PlanView> {
    const row = await this.db.plan.findFirst({
      where: { key, ...(activeOnly ? { isActive: true } : {}) },
    });
    if (!row)
      throw new ApiError(HttpStatus.NOT_FOUND, 'PLAN_NOT_FOUND', 'This plan is not available');
    return toPlanView(row);
  }

  /** The plan members are on without a subscription: the active free plan first in order. */
  async freePlan(): Promise<PlanView | null> {
    const row = await this.db.plan.findFirst({
      where: { interval: 'NONE', isActive: true },
      orderBy: [{ sortOrder: 'asc' }],
    });
    return row ? toPlanView(row) : null;
  }

  async create(adminId: string, input: unknown): Promise<PlanView> {
    const plan = this.valid(input);
    if (await this.db.plan.findFirst({ where: { key: plan.key, deletedAt: undefined } })) {
      throw new ApiError(HttpStatus.CONFLICT, 'PLAN_KEY_TAKEN', 'A plan with this key exists');
    }
    const row = await this.db.plan.create({
      data: { ...plan, features: plan.features, limits: plan.limits },
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.plan.create',
      entityType: 'plan',
      entityId: row.id,
      metadata: { key: plan.key },
    });
    return toPlanView(row);
  }

  async update(adminId: string, id: string, input: unknown): Promise<PlanView> {
    const current = await this.db.plan.findFirst({ where: { id } });
    if (!current) throw new ApiError(HttpStatus.NOT_FOUND, 'PLAN_NOT_FOUND', 'Plan not found');
    const plan = this.valid({ ...toPlanView(current), ...(input as object), key: current.key });
    const row = await this.db.plan.update({
      where: { id },
      data: { ...plan, features: plan.features, limits: plan.limits },
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.plan.update',
      entityType: 'plan',
      entityId: id,
      metadata: { key: current.key, pricePaise: { from: current.pricePaise, to: plan.pricePaise } },
    });
    return toPlanView(row);
  }

  private valid(input: unknown): PlanInput {
    const parsed = planInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'PLAN_INVALID', 'The plan is not valid', {
        errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    return parsed.data;
  }
}

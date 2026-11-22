import { HttpStatus, Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { PlanInterval, PlanLimits, PlanView, SubscriptionView } from '@rnp/shared';
import type { PlanEntitlements } from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  ENV,
  EventBus,
  NotificationsService,
  PRISMA,
  QUEUES,
  QueueService,
  RateLimiter,
  SettingsService,
  UsersService,
  type DbOrTx,
  type Db,
  type Env,
} from '../../core/index.js';
import { CreditsService } from './credits.service.js';
import { paymentsSettings } from './payments.manifest.js';
import { PlansService, toPlanView } from './plans.service.js';

export const EXPIRY_JOB = 'payments.expire-subscriptions';
export const REMINDER_JOB = 'payments.renewal-reminders';
const REMINDER_EVERY_MS = 60 * 60_000;
const TRIAL_REMINDER_DAYS = 3;
const EXPIRY_EVERY_MS = 15 * 60_000;
const CURRENT = ['TRIALING', 'ACTIVE'] as const;

/** Adds one billing period (calendar month or year). */
export function addPeriod(from: Date, interval: PlanInterval, periods = 1): Date | null {
  if (interval === 'NONE') return null;
  const d = new Date(from);
  if (interval === 'MONTH') d.setUTCMonth(d.getUTCMonth() + periods);
  else d.setUTCFullYear(d.getUTCFullYear() + periods);
  return d;
}

const subscriptionInclude = { plan: true } as const;

/**
 * Members' plans. Nobody pays automatically: a paid period ends unless the member buys again
 * (renewal reminders come with credits). Also answers "does this member's plan include X?"
 * for other modules (PLAN_ENTITLEMENTS).
 */
@Injectable()
export class SubscriptionsService implements PlanEntitlements, OnModuleInit {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly plans: PlansService,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    private readonly settings: SettingsService,
    private readonly queues: QueueService,
    private readonly credits: CreditsService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  onModuleInit(): void {
    this.queues.registerProcessor(QUEUES.maintenance, EXPIRY_JOB, () => this.expireDue());
    this.queues.registerScheduler(
      QUEUES.maintenance,
      'payments-expiry',
      EXPIRY_EVERY_MS,
      EXPIRY_JOB,
    );
    this.queues.registerProcessor(QUEUES.maintenance, REMINDER_JOB, () => this.remindDue());
    this.queues.registerScheduler(
      QUEUES.maintenance,
      'payments-reminders',
      REMINDER_EVERY_MS,
      REMINDER_JOB,
    );
  }

  /* Reading */

  async current(userId: string): Promise<SubscriptionView | null> {
    const row = await this.db.subscription.findFirst({
      where: { userId, status: { in: [...CURRENT] } },
      include: subscriptionInclude,
    });
    if (row) return this.toView(row);
    const free = await this.plans.freePlan();
    if (!free) return null;
    return {
      id: 'free',
      plan: free,
      status: 'ACTIVE',
      source: 'FREE',
      startsAt: new Date(0).toISOString(),
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      note: null,
    };
  }

  /** The member's current plan (free plan when none). */
  async planOf(userId: string): Promise<PlanView | null> {
    return (await this.current(userId))?.plan ?? null;
  }

  async has(userId: string, feature: string): Promise<boolean> {
    const plan = await this.planOf(userId);
    return Boolean(plan?.features.includes(feature));
  }

  async limitsOf(userId: string): Promise<PlanLimits | null> {
    return (await this.planOf(userId))?.limits ?? null;
  }

  /** Plan tiers the member may still try for free. */
  async trialsAvailable(userId: string): Promise<string[]> {
    if (!(await this.settings.getBoolean(paymentsSettings.freeEnabled))) return [];
    const [plans, used] = await Promise.all([
      this.plans.list({ publicOnly: true }),
      this.db.subscription.findMany({
        where: { userId, deletedAt: undefined },
        select: { plan: { select: { tier: true } } },
      }),
    ]);
    const usedTiers = new Set(used.map((u) => u.plan.tier));
    return [
      ...new Set(plans.filter((p) => p.trialDays > 0 && !usedTiers.has(p.tier)).map((p) => p.tier)),
    ];
  }

  /* Changing */

  /**
   * After payment: the same tier extends from the end of the current period; another plan
   * replaces the current one from now.
   */
  async activateFromOrder(
    tx: DbOrTx,
    userId: string,
    plan: PlanView,
    orderId: string,
    now = new Date(),
  ): Promise<void> {
    const current = await tx.subscription.findFirst({
      where: { userId, status: { in: [...CURRENT] } },
      include: subscriptionInclude,
    });
    if (
      current &&
      current.plan.tier === plan.tier &&
      current.status === 'ACTIVE' &&
      current.currentPeriodEnd
    ) {
      const from = current.currentPeriodEnd > now ? current.currentPeriodEnd : now;
      await tx.subscription.update({
        where: { id: current.id },
        data: {
          planId: plan.id,
          currentPeriodEnd: addPeriod(from, plan.interval),
          cancelAtPeriodEnd: false,
          orderId,
        },
      });
    } else {
      if (current) {
        await tx.subscription.update({
          where: { id: current.id },
          data: { status: 'CANCELLED', note: 'Replaced by a new plan' },
        });
      }
      await tx.subscription.create({
        data: {
          userId,
          planId: plan.id,
          status: 'ACTIVE',
          source: 'PURCHASE',
          startsAt: now,
          currentPeriodEnd: addPeriod(now, plan.interval),
          orderId,
        },
      });
    }
    await this.events.publish(
      tx,
      'subscription.changed',
      { userId, planKey: plan.key, tier: plan.tier, status: 'ACTIVE', source: 'PURCHASE' },
      { aggregateType: 'user', aggregateId: userId },
    );
  }

  async startTrial(userId: string, planKey: string): Promise<SubscriptionView> {
    const plan = await this.plans.byKey(planKey);
    if (plan.trialDays <= 0 || !(await this.trialsAvailable(userId)).includes(plan.tier)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'TRIAL_NOT_AVAILABLE',
        'A free trial of this plan is not available to you',
      );
    }
    const current = await this.db.subscription.findFirst({
      where: { userId, status: { in: [...CURRENT] } },
    });
    if (current) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'PLAN_ACTIVE',
        'You already have a plan; a trial starts only from the free plan',
      );
    }
    const now = new Date();
    const created = await this.db.$transaction(async (tx) => {
      const row = await tx.subscription.create({
        data: {
          userId,
          planId: plan.id,
          status: 'TRIALING',
          source: 'TRIAL',
          startsAt: now,
          currentPeriodEnd: new Date(now.getTime() + plan.trialDays * 86_400_000),
        },
      });
      await this.events.publish(
        tx,
        'subscription.changed',
        { userId, planKey: plan.key, tier: plan.tier, status: 'TRIALING', source: 'TRIAL' },
        { aggregateType: 'user', aggregateId: userId },
      );
      return row;
    });
    await this.credits.grant(userId, 'BOOST', {
      amount: plan.limits.boostCredits,
      reason: 'TRIAL',
      refType: 'subscription',
      refId: created.id,
      key: `sub-${created.id}`,
    });
    await this.notifyPlan(userId);
    return (await this.current(userId))!;
  }

  /** Paid or trial plan stops at the end of the period; nothing is refunded. */
  async setCancelAtPeriodEnd(userId: string, cancel: boolean): Promise<SubscriptionView | null> {
    const current = await this.db.subscription.findFirst({
      where: { userId, status: { in: [...CURRENT] } },
    });
    if (!current || !current.currentPeriodEnd) {
      throw new ApiError(HttpStatus.CONFLICT, 'NO_PAID_PLAN', 'You are on the free plan');
    }
    await this.db.subscription.update({
      where: { id: current.id },
      data: { cancelAtPeriodEnd: cancel },
    });
    await this.audit.record({
      actorUserId: userId,
      action: cancel ? 'payments.plan.cancel' : 'payments.plan.resume',
      entityType: 'subscription',
      entityId: current.id,
    });
    return this.current(userId);
  }

  /** Super Admin: give a member a plan without payment (days = null: no end). */
  async grant(
    adminId: string,
    input: { userId: string; planKey: string; days: number | null; note?: string },
  ): Promise<SubscriptionView> {
    const plan = await this.plans.byKey(input.planKey, { activeOnly: false });
    const profile = (await this.users.profiles([input.userId])).get(input.userId);
    if (!profile) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'Member not found');
    const now = new Date();
    const created = await this.db.$transaction(async (tx) => {
      await tx.subscription.updateMany({
        where: { userId: input.userId, status: { in: [...CURRENT] } },
        data: { status: 'CANCELLED', note: 'Replaced by a plan given by an admin' },
      });
      const row = await tx.subscription.create({
        data: {
          userId: input.userId,
          planId: plan.id,
          status: 'ACTIVE',
          source: 'ADMIN',
          startsAt: now,
          currentPeriodEnd: input.days ? new Date(now.getTime() + input.days * 86_400_000) : null,
          note: input.note ?? null,
          createdById: adminId,
        },
      });
      await this.events.publish(
        tx,
        'subscription.changed',
        {
          userId: input.userId,
          planKey: plan.key,
          tier: plan.tier,
          status: 'ACTIVE',
          source: 'ADMIN',
        },
        { actorUserId: adminId, aggregateType: 'user', aggregateId: input.userId },
      );
      return row;
    });
    await this.credits.grant(input.userId, 'BOOST', {
      amount: plan.limits.boostCredits,
      reason: 'GRANT',
      refType: 'subscription',
      refId: created.id,
      key: `sub-${created.id}`,
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.plan.grant',
      entityType: 'user',
      entityId: input.userId,
      metadata: { planKey: plan.key, days: input.days },
    });
    await this.notifyPlan(input.userId);
    return (await this.current(input.userId))!;
  }

  /** Refund: what the order bought ends now. */
  async endForOrder(tx: DbOrTx, orderId: string): Promise<string | null> {
    const sub = await tx.subscription.findFirst({
      where: { orderId, status: { in: [...CURRENT] } },
    });
    if (!sub) return null;
    await tx.subscription.update({
      where: { id: sub.id },
      data: { status: 'CANCELLED', currentPeriodEnd: new Date(), note: 'Refunded' },
    });
    return sub.userId;
  }

  /** Ends plans whose period is over. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.db.subscription.findMany({
      where: { status: { in: [...CURRENT] }, currentPeriodEnd: { lte: now } },
      include: subscriptionInclude,
      take: 500,
    });
    for (const sub of due) {
      await this.db.$transaction(async (tx) => {
        await tx.subscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED' } });
        await this.events.publish(
          tx,
          'subscription.changed',
          {
            userId: sub.userId,
            planKey: sub.plan.key,
            tier: sub.plan.tier,
            status: 'EXPIRED',
            source: sub.source,
          },
          { aggregateType: 'user', aggregateId: sub.userId },
        );
      });
      await this.notifyPlan(sub.userId);
    }
    if (due.length) this.logger.log(`Plans ended: ${due.length}`);
    return due.length;
  }

  /**
   * Reminds members before a paid plan ends (the configured number of days before, and one day
   * before) and before a trial ends. Nothing renews automatically, so the reminder links to
   * checkout. Each reminder is sent once per period.
   */
  async remindDue(now = new Date()): Promise<number> {
    const days = await this.settings.getNumber(paymentsSettings.reminderDays);
    const horizon = new Date(now.getTime() + Math.max(days, TRIAL_REMINDER_DAYS) * 86_400_000);
    const due = await this.db.subscription.findMany({
      where: {
        status: { in: [...CURRENT] },
        cancelAtPeriodEnd: false,
        source: { in: ['PURCHASE', 'TRIAL'] },
        currentPeriodEnd: { gt: now, lte: horizon },
      },
      include: subscriptionInclude,
      take: 500,
    });
    let sent = 0;
    const base = this.env.PUBLIC_BASE_URL.replace(/\/$/, '');
    for (const sub of due) {
      const left = (sub.currentPeriodEnd!.getTime() - now.getTime()) / 86_400_000;
      const trial = sub.status === 'TRIALING';
      if (trial ? left > TRIAL_REMINDER_DAYS : left > days) continue;
      const stage = trial ? 'trial' : left <= 1 ? '1d' : `${days}d`;
      const email = await this.users.emailOf(sub.userId);
      if (!email) continue;
      const once = await this.rateLimiter.consume(
        `renew:${sub.id}:${sub.currentPeriodEnd!.toISOString()}:${stage}`,
        1,
        40 * 86_400,
      );
      if (!once.allowed) continue;
      const ends = sub.currentPeriodEnd!.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'long',
      });
      await this.notifications.send(
        {
          channel: 'EMAIL',
          templateKey: 'payments.renewal_reminder',
          recipient: { userId: sub.userId, email },
          variables: {
            plan: sub.plan.name,
            ends,
            what: trial ? 'Your free trial' : 'Your plan',
            link: `${base}/checkout?plan=${encodeURIComponent(sub.plan.key)}`,
          },
          data: { href: `/checkout?plan=${sub.plan.key}` },
        },
        { dedupeKey: `renew-${sub.id}-${sub.currentPeriodEnd!.toISOString()}-${stage}` },
      );
      sent += 1;
    }
    return sent;
  }

  async notifyPlan(userId: string): Promise<void> {
    const current = await this.current(userId);
    if (!current) return;
    const until = current.currentPeriodEnd
      ? ` until ${new Date(current.currentPeriodEnd).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' })}`
      : '';
    const email = await this.users.emailOf(userId);
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/billing`;
    for (const channel of ['IN_APP', 'EMAIL'] as const) {
      if (channel === 'EMAIL' && !email) continue;
      await this.notifications.send(
        {
          channel,
          templateKey: 'payments.plan_changed',
          recipient: { userId, ...(channel === 'EMAIL' && email ? { email } : {}) },
          variables: { plan: current.plan.name, until, link },
          data: { href: '/billing' },
        },
        {
          dedupeKey: `plan-${userId}-${current.id}-${current.status}-${current.currentPeriodEnd ?? ''}-${channel}`,
        },
      );
    }
  }

  toView(row: {
    id: string;
    status: SubscriptionView['status'];
    source: SubscriptionView['source'];
    startsAt: Date;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    note: string | null;
    plan: Parameters<typeof toPlanView>[0];
  }): SubscriptionView {
    return {
      id: row.id,
      plan: toPlanView(row.plan),
      status: row.status,
      source: row.source,
      startsAt: row.startsAt.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: row.cancelAtPeriodEnd,
      note: row.note,
    };
  }
}

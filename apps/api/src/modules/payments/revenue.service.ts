import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { BOOST_PACK_KEY, type OrderItemType, type RevenueReport } from '@rnp/shared';
import { ApiError, PRISMA, type Db } from '../../core/index.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Start of a day in India time, as a UTC instant. */
function istStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 330 * 60_000);
}

function istToday(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Super Admin revenue: paid orders by item and provider, GST, refunds, monthly totals, and
 * subscriptions (active paid plans, recurring revenue, new and churned). Amounts in paise.
 */
@Injectable()
export class RevenueService {
  constructor(@Inject(PRISMA) private readonly db: Db) {}

  range(from?: string, to?: string): { from: string; to: string } {
    const end = to ?? istToday();
    const start = from ?? `${end.slice(0, 4)}-01-01`;
    if (!DATE.test(start) || !DATE.test(end) || start > end) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'RANGE_INVALID',
        'Use dates such as 2026-04-01, from before to',
      );
    }
    return { from: start, to: end };
  }

  async report(range: { from: string; to: string }): Promise<RevenueReport> {
    const start = istStart(range.from);
    const end = new Date(istStart(range.to).getTime() + 86_400_000);
    const [paid, refunded, plans, subs] = await Promise.all([
      // Refunded orders count as revenue when paid and as a refund later.
      this.db.paymentOrder.findMany({
        where: { status: { in: ['PAID', 'REFUNDED'] }, paidAt: { gte: start, lt: end } },
        select: {
          itemType: true,
          itemKey: true,
          description: true,
          provider: true,
          taxablePaise: true,
          totalPaise: true,
          discountPaise: true,
          cgstPaise: true,
          sgstPaise: true,
          igstPaise: true,
          paidAt: true,
        },
      }),
      this.db.paymentOrder.findMany({
        where: { status: 'REFUNDED', updatedAt: { gte: start, lt: end } },
        select: { taxablePaise: true, updatedAt: true },
      }),
      this.db.plan.findMany({
        select: { id: true, key: true, name: true, interval: true, pricePaise: true },
      }),
      this.db.subscription.findMany({
        where: { source: { in: ['PURCHASE', 'TRIAL'] }, deletedAt: undefined },
        select: {
          planId: true,
          status: true,
          source: true,
          startsAt: true,
          currentPeriodEnd: true,
          updatedAt: true,
          note: true,
          orderId: true,
        },
      }),
    ]);

    const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
    const gst = (r: (typeof paid)[number]) => r.cgstPaise + r.sgstPaise + r.igstPaise;
    const refundedPaise = sum(refunded, (r) => r.taxablePaise);

    const items = new Map<string, RevenueReport['byItem'][number]>();
    for (const r of paid) {
      const key =
        r.itemType === 'CREDITS' ? BOOST_PACK_KEY : r.itemType === 'PLAN' ? r.itemKey : r.itemType;
      const label =
        r.itemType === 'PLAN'
          ? (plans.find((p) => p.key === r.itemKey)?.name ?? r.itemKey)
          : r.itemType === 'CREDITS'
            ? 'Boost credits'
            : r.itemType === 'CARD_ORDER'
              ? 'Physical cards (NFC, metal, embossed)'
              : r.itemType;
      const row = items.get(`${r.itemType}:${key}`) ?? {
        itemType: r.itemType as OrderItemType,
        itemKey: key,
        label,
        orders: 0,
        taxablePaise: 0,
        grossPaise: 0,
      };
      row.orders += 1;
      row.taxablePaise += r.taxablePaise;
      row.grossPaise += r.totalPaise;
      items.set(`${r.itemType}:${key}`, row);
    }

    const providers = new Map<string, { provider: string; orders: number; grossPaise: number }>();
    for (const r of paid) {
      const row = providers.get(r.provider) ?? { provider: r.provider, orders: 0, grossPaise: 0 };
      row.orders += 1;
      row.grossPaise += r.totalPaise;
      providers.set(r.provider, row);
    }

    const months: RevenueReport['monthly'] = [];
    const month = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 7);
    for (let m = range.from.slice(0, 7); m <= range.to.slice(0, 7);) {
      months.push({
        month: m,
        taxablePaise: sum(
          paid.filter((r) => month(r.paidAt!) === m),
          (r) => r.taxablePaise,
        ),
        gstPaise: sum(
          paid.filter((r) => month(r.paidAt!) === m),
          gst,
        ),
        refundedPaise: sum(
          refunded.filter((r) => month(r.updatedAt) === m),
          (r) => r.taxablePaise,
        ),
      });
      const [y, mo] = m.split('-').map(Number) as [number, number];
      m = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
    }

    // Subscriptions
    const now = new Date();
    const planOf = (id: string) => plans.find((p) => p.id === id);
    const current = subs.filter((s) => s.status === 'ACTIVE' || s.status === 'TRIALING');
    const activePaid = current.filter((s) => s.status === 'ACTIVE' && s.source === 'PURCHASE');
    const byPlan = new Map<string, { planKey: string; name: string; active: number }>();
    let mrr = 0;
    for (const s of activePaid) {
      const p = planOf(s.planId);
      if (!p) continue;
      const row = byPlan.get(p.key) ?? { planKey: p.key, name: p.name, active: 0 };
      row.active += 1;
      byPlan.set(p.key, row);
      mrr +=
        p.interval === 'YEAR'
          ? Math.round(p.pricePaise / 12)
          : p.interval === 'MONTH'
            ? p.pricePaise
            : 0;
    }
    const paidSubs = subs.filter((s) => s.source === 'PURCHASE');
    const ended = (s: (typeof subs)[number]) =>
      (s.status === 'EXPIRED' ||
        (s.status === 'CANCELLED' && s.note !== 'Replaced by a new plan')) &&
      s.updatedAt >= start &&
      s.updatedAt < end;
    const churned = paidSubs.filter(ended).length;
    const activeAtStart = paidSubs.filter(
      (s) =>
        s.startsAt < start &&
        (s.status === 'ACTIVE' || s.updatedAt >= start || (s.currentPeriodEnd ?? now) >= start),
    ).length;

    return {
      range,
      totals: {
        orders: paid.length,
        grossPaise: sum(paid, (r) => r.totalPaise),
        taxablePaise: sum(paid, (r) => r.taxablePaise),
        gstPaise: sum(paid, gst),
        discountPaise: sum(paid, (r) => r.discountPaise),
        refundedPaise,
        netPaise: sum(paid, (r) => r.taxablePaise) - refundedPaise,
      },
      byItem: [...items.values()].sort((a, b) => b.taxablePaise - a.taxablePaise),
      byProvider: [...providers.values()].sort((a, b) => b.grossPaise - a.grossPaise),
      monthly: months,
      subscriptions: {
        activePaid: activePaid.length,
        trialing: current.filter((s) => s.status === 'TRIALING').length,
        byPlan: [...byPlan.values()].sort((a, b) => b.active - a.active),
        mrrPaise: mrr,
        newInRange: paidSubs.filter((s) => s.startsAt >= start && s.startsAt < end).length,
        churnedInRange: churned,
        churnRate: activeAtStart > 0 ? Math.min(1, churned / activeAtStart) : null,
      },
    };
  }

  async csv(range: { from: string; to: string }): Promise<string> {
    const r = await this.report(range);
    const rupees = (p: number) => (p / 100).toFixed(2);
    const lines: Array<Array<string | number>> = [
      ['month', 'revenue_before_gst_inr', 'gst_inr', 'refunds_inr'],
      ...r.monthly.map((m) => [
        m.month,
        rupees(m.taxablePaise),
        rupees(m.gstPaise),
        rupees(m.refundedPaise),
      ]),
      [],
      ['item', 'orders', 'revenue_before_gst_inr', 'paid_with_gst_inr'],
      ...r.byItem.map((i) => [i.label, i.orders, rupees(i.taxablePaise), rupees(i.grossPaise)]),
    ];
    return lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
}

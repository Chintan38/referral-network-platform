import { Inject, Injectable } from '@nestjs/common';
import {
  CARD_EVENTS,
  CARD_SOURCES,
  cardContentSchema,
  type AdminCardReport,
  type CardDailyStats,
  type CardEventType,
  type CardSource,
} from '@rnp/shared';
import { PRISMA, type Db } from '../../core/index.js';
import { AdminThemesService } from './admin-themes.service.js';
import { CardsService } from './cards.service.js';

const DAYS = 30;
const TOP_CARDS = 20;
/** Taps are every counted action except a page view. */
const TAP_EVENTS = CARD_EVENTS.filter((e) => e !== 'VIEW');

/** Calendar days in India time, oldest first, ending today. */
function lastDays(count: number): string[] {
  const today = new Date(Date.now() + 330 * 60_000);
  return Array.from({ length: count }, (_, i) =>
    new Date(today.getTime() - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  );
}

/**
 * Card reports: daily views, taps, saves and leads for a card owner, and the platform report
 * (theme usage, top cards) for admins. Counts only; visitors are never identified.
 */
@Injectable()
export class CardReportsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly cards: CardsService,
    private readonly themes: AdminThemesService,
  ) {}

  async daily(ownerId: string): Promise<CardDailyStats> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const since = new Date(Date.now() - DAYS * 86_400_000);
    const [perDay, leadsPerDay, sources, devices, byType] = await Promise.all([
      this.db.$queryRaw<Array<{ day: string; event_type: string; n: bigint }>>`
        SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
               event_type, count(*) AS n
        FROM card_views
        WHERE card_id = ${cardId}::uuid AND created_at >= ${since} AND deleted_at IS NULL
        GROUP BY 1, 2`,
      this.db.$queryRaw<Array<{ day: string; n: bigint }>>`
        SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, count(*) AS n
        FROM card_leads
        WHERE card_id = ${cardId}::uuid AND created_at >= ${since} AND deleted_at IS NULL
        GROUP BY 1`,
      this.db.cardView.groupBy({
        by: ['source'],
        where: { cardId, createdAt: { gte: since }, eventType: 'VIEW' },
        _count: { _all: true },
      }),
      this.db.cardView.groupBy({
        by: ['device'],
        where: { cardId, createdAt: { gte: since }, eventType: 'VIEW' },
        _count: { _all: true },
      }),
      this.db.cardView.groupBy({
        by: ['eventType'],
        where: { cardId, createdAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);
    const days = lastDays(DAYS).map((date) => {
      const rows = perDay.filter((r) => r.day === date);
      const sum = (types: readonly string[]) =>
        rows.filter((r) => types.includes(r.event_type)).reduce((a, r) => a + Number(r.n), 0);
      return {
        date,
        views: sum(['VIEW']),
        taps: sum(TAP_EVENTS),
        saves: sum(['SAVE_CONTACT']),
        leads: Number(leadsPerDay.find((l) => l.day === date)?.n ?? 0),
      };
    });
    const sourceCounts: CardDailyStats['sources'] = {};
    for (const s of sources) {
      if ((CARD_SOURCES as readonly string[]).includes(s.source)) {
        sourceCounts[s.source as CardSource] = s._count._all;
      }
    }
    const taps: CardDailyStats['taps'] = {};
    for (const t of byType) {
      if (t.eventType !== 'VIEW' && (CARD_EVENTS as readonly string[]).includes(t.eventType)) {
        taps[t.eventType as CardEventType] = t._count._all;
      }
    }
    return {
      days,
      sources: sourceCounts,
      devices: Object.fromEntries(devices.map((d) => [d.device, d._count._all])),
      taps,
    };
  }

  async adminReport(): Promise<AdminCardReport> {
    const since = new Date(Date.now() - DAYS * 86_400_000);
    const [cards, published, events, leads30, nfcActive, openOrders, templates, top, topLeads] =
      await Promise.all([
        this.db.card.count(),
        this.db.card.count({ where: { status: 'PUBLISHED' } }),
        this.db.cardView.groupBy({
          by: ['eventType'],
          where: { createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.db.cardLead.count({ where: { createdAt: { gte: since } } }),
        this.db.nfcCard.count({ where: { status: 'ACTIVE' } }),
        this.db.cardOrder.count({
          where: { status: { in: ['AWAITING_PAYMENT', 'PAID', 'IN_PRODUCTION', 'SHIPPED'] } },
        }),
        this.db.cardTemplate.findMany({
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: { id: true, key: true, name: true, isPremium: true },
        }),
        this.db.$queryRaw<Array<{ card_id: string; views: bigint; taps: bigint; saves: bigint }>>`
          SELECT card_id,
                 count(*) FILTER (WHERE event_type = 'VIEW') AS views,
                 count(*) FILTER (WHERE event_type <> 'VIEW') AS taps,
                 count(*) FILTER (WHERE event_type = 'SAVE_CONTACT') AS saves
          FROM card_views
          WHERE created_at >= ${since} AND deleted_at IS NULL
          GROUP BY card_id
          ORDER BY views DESC
          LIMIT ${TOP_CARDS}`,
        this.db.cardLead.groupBy({
          by: ['cardId'],
          where: { createdAt: { gte: since } },
          _count: { _all: true },
        }),
      ]);
    const count = (types: readonly string[]) =>
      events.filter((e) => types.includes(e.eventType)).reduce((a, e) => a + e._count._all, 0);
    const usage = await this.themes.usage(templates.map((t) => t.id));
    const byStatus = await this.db.cardOrder.groupBy({ by: ['status'], _count: { _all: true } });
    const topRows = await this.db.card.findMany({
      where: { id: { in: top.map((t) => t.card_id) } },
      select: { id: true, username: true, content: true, template: { select: { key: true } } },
    });
    return {
      totals: {
        cards,
        published,
        views30Days: count(['VIEW']),
        taps30Days: count(TAP_EVENTS),
        saves30Days: count(['SAVE_CONTACT']),
        leads30Days: leads30,
        nfcActive,
        openOrders,
      },
      ordersByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      themes: templates.map((t) => ({
        key: t.key,
        name: t.name,
        tier: t.isPremium ? 'premium' : 'free',
        usage: usage.get(t.id)!,
      })),
      topCards: top.flatMap((t) => {
        const card = topRows.find((c) => c.id === t.card_id);
        if (!card) return [];
        const content = cardContentSchema.safeParse(card.content);
        return [
          {
            username: card.username,
            displayName: content.success ? (content.data.displayName ?? null) : null,
            themeKey: card.template.key,
            views: Number(t.views),
            taps: Number(t.taps),
            saves: Number(t.saves),
            leads: topLeads.find((l) => l.cardId === card.id)?._count._all ?? 0,
          },
        ];
      }),
    };
  }
}

import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@rnp/plugin-sdk';
import type { AnalyticsEventType } from '@rnp/shared';
import { HandlesEvent, PRISMA, type Db } from '../../core/index.js';

/** One row to store; the dedupe key makes redelivered events harmless. */
interface Row {
  owner: string;
  type: AnalyticsEventType;
  entityType?: string;
  entityId?: string;
  source?: string | null;
  device?: string | null;
  city?: string | null;
  visitorHash?: string | null;
  meta?: Record<string, unknown>;
}

/** Card interaction types (cards module) to analytics event types. */
const CARD_TAPS: Record<string, AnalyticsEventType> = {
  VIEW: 'card_view',
  CALL: 'call_tap',
  WHATSAPP: 'whatsapp_tap',
  EMAIL: 'email_tap',
  SMS: 'sms_tap',
  DIRECTIONS: 'directions_tap',
  SAVE_CONTACT: 'save_contact',
  SOCIAL: 'social_link_click',
  SHARE: 'card_share',
  WEBSITE: 'website_click',
};

const POSITIVE_OUTCOMES = ['INTRO_DONE', 'BUSINESS_CLOSED'];

/**
 * Turns domain events from every module into append-only analytics events, one per member
 * whose dashboard counts it. Counterparts are kept only where both sides agreed to be known
 * (accepted introductions); the asker is never told who declined.
 */
@Injectable()
export class AnalyticsHandlers {
  constructor(@Inject(PRISMA) private readonly db: Db) {}

  async store(event: DomainEvent, rows: Row[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.analyticsEvent.createMany({
      data: rows.map((r, i) => ({
        ownerUserId: r.owner,
        eventType: r.type,
        entityType: r.entityType ?? null,
        entityId: r.entityId ?? null,
        source: r.source ?? null,
        device: r.device ?? null,
        city: r.city ?? null,
        anonymousVisitorHash: r.visitorHash ?? null,
        meta: (r.meta ?? {}) as object,
        occurredAt: new Date(event.occurredAt),
        dedupeKey: `${event.id}:${r.owner}:${r.type}:${i}`,
      })),
      skipDuplicates: true,
    });
  }

  /* Digital card */

  @HandlesEvent('card.interaction', 'analytics.card-interaction')
  async onCardInteraction(event: DomainEvent<'card.interaction'>): Promise<void> {
    const p = event.payload;
    const type = CARD_TAPS[p.type];
    if (!type) return;
    const base = {
      owner: p.ownerId,
      entityType: 'card',
      entityId: p.cardId,
      source: p.source,
      device: p.device,
      city: p.city,
      visitorHash: p.visitorHash,
    };
    const rows: Row[] = [{ ...base, type }];
    // A view that came from the QR code or an NFC chip is also a scan or a tap.
    if (type === 'card_view' && p.source === 'qr') rows.push({ ...base, type: 'qr_scan' });
    if (type === 'card_view' && p.source === 'nfc') rows.push({ ...base, type: 'nfc_tap' });
    await this.store(event, rows);
  }

  @HandlesEvent('lead.created', 'analytics.lead-created')
  async onLead(event: DomainEvent<'lead.created'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      { owner: p.ownerId, type: 'lead_submitted', entityType: 'card_lead', entityId: p.leadId },
    ]);
  }

  @HandlesEvent('appointment.booked', 'analytics.appointment-booked')
  async onAppointment(event: DomainEvent<'appointment.booked'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      {
        owner: p.ownerId,
        type: 'appointment_booked',
        entityType: 'appointment',
        entityId: p.appointmentId,
      },
    ]);
  }

  /* Chat */

  @HandlesEvent('message.sent', 'analytics.message-sent')
  async onMessage(event: DomainEvent<'message.sent'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      {
        owner: p.senderId,
        type: 'message_sent',
        entityType: 'introduction',
        entityId: p.introductionId,
        meta: p.responseSeconds !== null ? { responseSeconds: p.responseSeconds } : {},
      },
      {
        owner: p.recipientId,
        type: 'message_received',
        entityType: 'introduction',
        entityId: p.introductionId,
      },
    ]);
  }

  /* Network */

  @HandlesEvent('connection.created', 'analytics.connection-created')
  async onConnection(event: DomainEvent<'connection.created'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      {
        owner: p.ownerId,
        type: 'connection_added',
        entityType: 'connection',
        entityId: p.connectionId,
      },
    ]);
  }

  @HandlesEvent('ask.created', 'analytics.ask-created')
  async onAsk(event: DomainEvent<'ask.created'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      {
        owner: p.askerId,
        type: 'ask_posted',
        entityType: 'ask',
        entityId: p.askId,
        source: p.source,
      },
    ]);
  }

  @HandlesEvent('ask.matched', 'analytics.ask-matched')
  async onAskMatched(event: DomainEvent<'ask.matched'>): Promise<void> {
    const p = event.payload;
    const rows: Row[] = (p.holderIds ?? []).map((holderId) => ({
      owner: holderId,
      type: 'match_received' as const,
      entityType: 'ask',
      entityId: p.askId,
    }));
    if (p.askerId) {
      rows.push({
        owner: p.askerId,
        type: 'ask_matched',
        entityType: 'ask',
        entityId: p.askId,
        meta: { newMatches: p.newMatches },
      });
    }
    await this.store(event, rows);
  }

  @HandlesEvent('intro.requested', 'analytics.intro-requested')
  async onIntroRequested(event: DomainEvent<'intro.requested'>): Promise<void> {
    const p = event.payload;
    const rows: Row[] = [
      {
        owner: p.holderId,
        type: 'intro_requested',
        entityType: 'ask',
        entityId: p.askId,
        meta: { role: 'HOLDER' },
      },
    ];
    if (p.askerId) {
      rows.push({
        owner: p.askerId,
        type: 'intro_requested',
        entityType: 'ask',
        entityId: p.askId,
        meta: { role: 'ASKER' },
      });
    }
    await this.store(event, rows);
  }

  @HandlesEvent('intro.accepted', 'analytics.intro-accepted')
  async onIntroAccepted(event: DomainEvent<'intro.accepted'>): Promise<void> {
    const p = event.payload;
    const intro = { entityType: 'introduction', entityId: p.introductionId };
    await this.store(event, [
      {
        owner: p.holderId,
        type: 'intro_accepted',
        ...intro,
        meta: { role: 'HOLDER', partnerId: p.askerId },
      },
      {
        owner: p.askerId,
        type: 'intro_accepted',
        ...intro,
        meta: { role: 'ASKER', partnerId: p.holderId },
      },
      { owner: p.holderId, type: 'referral_given', ...intro, meta: { partnerId: p.askerId } },
      { owner: p.askerId, type: 'referral_received', ...intro, meta: { partnerId: p.holderId } },
    ]);
  }

  @HandlesEvent('intro.declined', 'analytics.intro-declined')
  async onIntroDeclined(event: DomainEvent<'intro.declined'>): Promise<void> {
    const p = event.payload;
    // No counterpart on either row: the asker is never told who declined.
    const rows: Row[] = [
      {
        owner: p.holderId,
        type: 'intro_declined',
        entityType: 'ask',
        entityId: p.askId,
        meta: { role: 'HOLDER' },
      },
    ];
    if (p.askerId) {
      rows.push({
        owner: p.askerId,
        type: 'intro_declined',
        entityType: 'ask',
        entityId: p.askId,
        meta: { role: 'ASKER' },
      });
    }
    await this.store(event, rows);
  }

  @HandlesEvent('intro.confirmed', 'analytics.intro-confirmed')
  async onIntroConfirmed(event: DomainEvent<'intro.confirmed'>): Promise<void> {
    const p = event.payload;
    const intro = { entityType: 'introduction', entityId: p.introductionId };
    const positive =
      POSITIVE_OUTCOMES.includes(p.askerOutcome) || POSITIVE_OUTCOMES.includes(p.holderOutcome);
    const closed = p.askerOutcome === 'BUSINESS_CLOSED' || p.holderOutcome === 'BUSINESS_CLOSED';
    const rows: Row[] = [
      { owner: p.askerId, type: 'intro_completed', ...intro, meta: { positive, role: 'ASKER' } },
      { owner: p.holderId, type: 'intro_completed', ...intro, meta: { positive, role: 'HOLDER' } },
    ];
    if (closed) {
      const value = Math.max(0, Math.round(p.dealValue ?? 0));
      rows.push(
        {
          owner: p.askerId,
          type: 'business_closed',
          ...intro,
          meta: { value, partnerId: p.holderId, role: 'ASKER' },
        },
        {
          owner: p.holderId,
          type: 'business_closed',
          ...intro,
          meta: { value, partnerId: p.askerId, role: 'HOLDER' },
        },
      );
    }
    await this.store(event, rows);
  }

  /* Reputation */

  @HandlesEvent('testimonial.approved', 'analytics.testimonial-approved')
  async onTestimonial(event: DomainEvent<'testimonial.approved'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      {
        owner: p.subjectId,
        type: 'testimonial_received',
        entityType: 'testimonial',
        entityId: p.testimonialId,
        meta: p.rating !== undefined ? { rating: p.rating } : {},
      },
    ]);
  }

  @HandlesEvent('points.awarded', 'analytics.points-awarded')
  async onPoints(event: DomainEvent<'points.awarded'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      { owner: p.userId, type: 'points_earned', meta: { points: p.points, rule: p.rule } },
    ]);
  }

  @HandlesEvent('points.level_changed', 'analytics.level-changed')
  async onLevel(event: DomainEvent<'points.level_changed'>): Promise<void> {
    const p = event.payload;
    await this.store(event, [
      { owner: p.userId, type: 'level_changed', meta: { from: p.from, to: p.to } },
    ]);
  }

  /* Accounts */

  @HandlesEvent('user.registered', 'analytics.user-registered')
  async onRegistered(event: DomainEvent<'user.registered'>): Promise<void> {
    await this.store(event, [
      { owner: event.payload.userId, type: 'user_registered', source: event.payload.method },
    ]);
  }

  @HandlesEvent('user.logged_in', 'analytics.user-logged-in')
  async onLogin(event: DomainEvent<'user.logged_in'>): Promise<void> {
    await this.store(event, [{ owner: event.payload.userId, type: 'user_logged_in' }]);
  }

  @HandlesEvent('user.active', 'analytics.user-active')
  async onActive(event: DomainEvent<'user.active'>): Promise<void> {
    await this.store(event, [{ owner: event.payload.userId, type: 'user_active' }]);
  }

  /** Erasure: the member's analytics go; other members' rows lose the link to them. */
  async eraseFor(userId: string): Promise<void> {
    await this.db.$transaction([
      this.db.analyticsEvent.deleteMany({ where: { ownerUserId: userId } }),
      this.db.dailyStat.deleteMany({ where: { ownerUserId: userId } }),
      this.db.analyticsPreference.deleteMany({ where: { userId } }),
      this.db.$executeRaw`
        UPDATE analytics_events SET meta = meta - 'partnerId'
        WHERE meta->>'partnerId' = ${userId}`,
    ]);
  }
}

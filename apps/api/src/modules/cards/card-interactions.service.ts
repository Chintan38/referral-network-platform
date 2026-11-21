import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  appointmentSlots,
  CARD_EVENTS,
  type AppointmentStatus,
  type AppointmentView,
  type CardEventType,
  type CardLeadView,
  type CardSource,
  type CardStats,
  type LeadStatus,
} from '@rnp/shared';
import { createHmac } from 'node:crypto';
import {
  ApiError,
  ENV,
  EventBus,
  NotificationsService,
  PRISMA,
  RateLimiter,
  UsersService,
  type Db,
  type Env,
  type RequestMeta,
} from '../../core/index.js';
import { CardsService } from './cards.service.js';

/** Cards show appointment times in India time (no daylight saving: a fixed +05:30). */
const CARD_UTC_OFFSET_MINUTES = 330;
const LEADS_PER_IP_PER_HOUR = 10;
const BOOKINGS_PER_IP_PER_HOUR = 10;
const EVENTS_PER_VISITOR_PER_MINUTE = 60;
const BOT =
  /bot|crawler|spider|crawling|preview|facebookexternalhit|whatsapp|slurp|curl|wget|headless/i;
const PREVIEW_LENGTH = 200;

function device(userAgent: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet/i.test(userAgent)) return 'tablet';
  if (/mobi|android|iphone/i.test(userAgent)) return 'mobile';
  return 'desktop';
}

/** UTC time of a local date and HH:MM in card time. */
function cardTimeToUtc(date: string, time: string): Date {
  const utc = Date.parse(`${date}T${time}:00Z`);
  return new Date(utc - CARD_UTC_OFFSET_MINUTES * 60_000);
}

function localDateTime(at: Date): { date: string; time: string } {
  const local = new Date(at.getTime() + CARD_UTC_OFFSET_MINUTES * 60_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export interface LeadInput {
  name: string;
  email?: string;
  phone?: string;
  message?: string;
  /** Hidden field; people leave it empty, bots fill it. */
  website?: string;
}

export interface BookingInput {
  name: string;
  email?: string;
  phone?: string;
  note?: string;
  date: string;
  time: string;
}

/**
 * What visitors do on a card: views and taps (counted without storing the IP address), the
 * Connect-with-me form and appointment bookings; and the owner's inbox for them.
 */
@Injectable()
export class CardInteractionsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly cards: CardsService,
    private readonly rateLimiter: RateLimiter,
    private readonly events: EventBus,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
  ) {}

  /** A salted daily hash: counts unique visitors without keeping who they are. */
  private visitorHash(meta: RequestMeta): string {
    const day = new Date().toISOString().slice(0, 10);
    return createHmac('sha256', this.env.JWT_ACCESS_SECRET)
      .update(`${day}|${meta.ip ?? ''}|${meta.userAgent ?? ''}`)
      .digest('hex')
      .slice(0, 32);
  }

  async record(
    username: string,
    input: { type: CardEventType; source?: CardSource },
    meta: RequestMeta,
  ): Promise<{ counted: boolean }> {
    if (BOT.test(meta.userAgent ?? '')) return { counted: false };
    const card = await this.cards.publishedCard(username);
    // The owner switched visit counting off for this card.
    if (!card.content.privacy.analytics) return { counted: false };
    const fingerprint = this.visitorHash(meta);
    // Visitors who ask not to be tracked are counted, but never as a returning visitor.
    const visitorHash = meta.doNotTrack ? '' : fingerprint;
    const check = await this.rateLimiter.consume(
      `card-event:${card.id}:${fingerprint}`,
      EVENTS_PER_VISITOR_PER_MINUTE,
      60,
    );
    if (!check.allowed) return { counted: false };
    const source = input.source ?? 'link';
    const deviceType = device(meta.userAgent ?? '');
    await this.db.$transaction(async (tx) => {
      await tx.cardView.create({
        data: { cardId: card.id, eventType: input.type, source, device: deviceType, visitorHash },
      });
      await this.events.publish(
        tx,
        'card.interaction',
        {
          cardId: card.id,
          ownerId: card.ownerId,
          type: input.type,
          source,
          device: deviceType,
          visitorHash,
          city: meta.doNotTrack ? null : meta.city,
        },
        { aggregateType: 'card', aggregateId: card.id },
      );
    });
    return { counted: true };
  }

  async createLead(username: string, input: LeadInput, meta: RequestMeta): Promise<{ ok: true }> {
    const card = await this.cards.publishedCard(username);
    if (!card.content.leadForm.enabled) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'LEADS_OFF', 'This card does not take enquiries');
    }
    // Bots that fill the hidden field get the same answer but nothing is stored.
    if (input.website) return { ok: true };
    if (!input.email && !input.phone) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'CONTACT_REQUIRED',
        'Give an email or a phone number',
      );
    }
    await this.limit(`card-lead:${meta.ip ?? 'unknown'}`, LEADS_PER_IP_PER_HOUR);
    const lead = await this.db.$transaction(async (tx) => {
      const row = await tx.cardLead.create({
        data: {
          cardId: card.id,
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          message: input.message ?? null,
        },
        select: { id: true },
      });
      await this.events.publish(
        tx,
        'lead.created',
        { leadId: row.id, cardId: card.id, ownerId: card.ownerId },
        { aggregateType: 'card', aggregateId: card.id },
      );
      return row;
    });
    const message = input.message ?? '';
    await this.notifyOwner(card.ownerId, 'cards.new_lead', `lead-${lead.id}`, {
      name: input.name,
      preview:
        message.length > PREVIEW_LENGTH ? `${message.slice(0, PREVIEW_LENGTH - 1)}…` : message,
    });
    return { ok: true };
  }

  async slots(username: string, date: string): Promise<{ date: string; times: string[] }> {
    const card = await this.cards.publishedCard(username);
    return { date, times: await this.freeTimes(card.id, card.content.appointment, date) };
  }

  async book(username: string, input: BookingInput, meta: RequestMeta): Promise<AppointmentView> {
    const card = await this.cards.publishedCard(username);
    const config = card.content.appointment;
    if (!config.enabled) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'BOOKING_OFF', 'This card does not take bookings');
    }
    if (!input.email && !input.phone) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'CONTACT_REQUIRED',
        'Give an email or a phone number',
      );
    }
    if (!(await this.freeTimes(card.id, config, input.date)).includes(input.time)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'SLOT_TAKEN',
        'This time is not available. Choose another.',
      );
    }
    await this.limit(`card-booking:${meta.ip ?? 'unknown'}`, BOOKINGS_PER_IP_PER_HOUR);
    const startsAt = cardTimeToUtc(input.date, input.time);
    const endsAt = new Date(startsAt.getTime() + config.slotMinutes * 60_000);
    let appointment: AppointmentView;
    try {
      appointment = await this.db.$transaction(async (tx) => {
        const row = await tx.appointment.create({
          data: {
            cardId: card.id,
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            note: input.note ?? null,
            startsAt,
            endsAt,
          },
          select: appointmentSelect,
        });
        await this.events.publish(
          tx,
          'appointment.booked',
          {
            appointmentId: row.id,
            cardId: card.id,
            ownerId: card.ownerId,
            startsAt: startsAt.toISOString(),
          },
          { aggregateType: 'card', aggregateId: card.id },
        );
        return toAppointment(row);
      });
    } catch (error) {
      // Two visitors chose the same time at once: the unique index keeps one.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'SLOT_TAKEN',
          'This time was just taken. Choose another.',
        );
      }
      throw error;
    }
    await this.notifyOwner(card.ownerId, 'cards.new_appointment', `appointment-${appointment.id}`, {
      name: input.name,
      when: `${input.date} at ${input.time}`,
    });
    return appointment;
  }

  async leads(ownerId: string): Promise<CardLeadView[]> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const rows = await this.db.cardLead.findMany({
      where: { cardId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        message: true,
        status: true,
        createdAt: true,
      },
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async setLeadStatus(ownerId: string, id: string, status: LeadStatus): Promise<CardLeadView[]> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const updated = await this.db.cardLead.updateMany({ where: { id, cardId }, data: { status } });
    if (updated.count === 0)
      throw new ApiError(HttpStatus.NOT_FOUND, 'LEAD_NOT_FOUND', 'Not found');
    return this.leads(ownerId);
  }

  async appointments(ownerId: string): Promise<AppointmentView[]> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const rows = await this.db.appointment.findMany({
      where: { cardId },
      orderBy: { startsAt: 'asc' },
      take: 200,
      select: appointmentSelect,
    });
    return rows.map(toAppointment);
  }

  async setAppointmentStatus(
    ownerId: string,
    id: string,
    status: AppointmentStatus,
  ): Promise<AppointmentView[]> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const updated = await this.db.appointment.updateMany({
      where: { id, cardId },
      data: { status },
    });
    if (updated.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'APPOINTMENT_NOT_FOUND', 'Not found');
    }
    return this.appointments(ownerId);
  }

  async stats(ownerId: string): Promise<CardStats> {
    const cardId = await this.cards.cardIdOf(ownerId);
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [byType, visitors, leads, appointments] = await Promise.all([
      this.db.cardView.groupBy({
        by: ['eventType'],
        where: { cardId, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.db.cardView.findMany({
        where: { cardId, createdAt: { gte: since }, eventType: 'VIEW' },
        distinct: ['visitorHash'],
        select: { visitorHash: true },
      }),
      this.db.cardLead.count({ where: { cardId } }),
      this.db.appointment.count({ where: { cardId } }),
    ]);
    const last30Days: CardStats['last30Days'] = {};
    for (const row of byType) {
      if ((CARD_EVENTS as readonly string[]).includes(row.eventType)) {
        last30Days[row.eventType as CardEventType] = row._count._all;
      }
    }
    return { last30Days, uniqueVisitors30Days: visitors.length, leads, appointments };
  }

  private async freeTimes(
    cardId: string,
    config: Parameters<typeof appointmentSlots>[0],
    date: string,
  ): Promise<string[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'DATE_INVALID', 'Use a date such as 2026-12-01');
    }
    const dayStart = cardTimeToUtc(date, '00:00');
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const booked = await this.db.appointment.findMany({
      where: {
        cardId,
        status: { in: ['REQUESTED', 'CONFIRMED'] },
        startsAt: { gte: dayStart, lt: dayEnd },
      },
      select: { startsAt: true },
    });
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const now = localDateTime(new Date());
    return appointmentSlots(
      config,
      weekday,
      booked.map((b) => localDateTime(b.startsAt).time),
    ).filter((time) => date > now.date || (date === now.date && time > now.time));
  }

  private async limit(key: string, max: number): Promise<void> {
    const check = await this.rateLimiter.consume(key, max, 3600);
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many requests. Try again later.',
        {
          retryAfterSeconds: check.retryAfterSeconds,
        },
      );
    }
  }

  private async notifyOwner(
    ownerId: string,
    templateKey: string,
    dedupeKey: string,
    variables: Record<string, string>,
  ): Promise<void> {
    const [email, profile] = await Promise.all([
      this.users.emailOf(ownerId),
      this.users.profiles([ownerId]).then((m) => m.get(ownerId)),
    ]);
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/card/inbox`;
    for (const channel of ['IN_APP', 'EMAIL'] as const) {
      if (channel === 'EMAIL' && (!email || profile?.emailNotifications === false)) continue;
      await this.notifications.send(
        {
          channel,
          templateKey,
          recipient: { userId: ownerId, ...(channel === 'EMAIL' && email ? { email } : {}) },
          variables: { ...variables, link },
          data: { href: '/card/inbox' },
        },
        { dedupeKey: `${dedupeKey}-${channel.toLowerCase()}` },
      );
    }
  }
}

const appointmentSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  note: true,
  startsAt: true,
  endsAt: true,
  status: true,
  createdAt: true,
} as const;

function toAppointment(row: {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  note: string | null;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  createdAt: Date;
}): AppointmentView {
  return {
    ...row,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

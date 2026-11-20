import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  PersonSummary,
  SupportTicketDetail,
  SupportTicketView,
  TicketCategory,
  TicketStatus,
} from '@rnp/shared';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ApiError,
  ENV,
  NotificationsService,
  pageArgs,
  PRISMA,
  UsersService,
  type Db,
  type Env,
  type PageQueryDto,
  type Paginated,
} from '../../core/index.js';

const PREVIEW_LENGTH = 300;
const SUPPORT_NAME = 'Support team';

const ticketSelect = {
  id: true,
  userId: true,
  subject: true,
  category: true,
  status: true,
  lastMessageAt: true,
  createdAt: true,
  closedAt: true,
} as const;

type TicketRow = {
  id: string;
  userId: string;
  subject: string;
  category: string;
  status: TicketStatus;
  lastMessageAt: Date;
  createdAt: Date;
  closedAt: Date | null;
};

/**
 * Support tickets: a member writes, admins answer in the same thread. Members see admins as
 * the support team, not by name. A member reply reopens an answered ticket.
 */
@Injectable()
export class SupportService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    @Inject(ENV) private readonly env: Env,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
  ) {}

  async open(
    userId: string,
    input: { subject: string; category: TicketCategory; body: string },
  ): Promise<SupportTicketDetail> {
    const ticket = await this.db.supportTicket.create({
      data: {
        userId,
        subject: input.subject,
        category: input.category,
        messages: { create: { authorId: userId, fromStaff: false, body: input.body } },
      },
      select: { id: true },
    });
    return this.detail(ticket.id, { userId });
  }

  async mine(userId: string): Promise<SupportTicketView[]> {
    const rows = (await this.db.supportTicket.findMany({
      where: { userId },
      orderBy: { lastMessageAt: 'desc' },
      take: 100,
      select: ticketSelect,
    })) as TicketRow[];
    return this.views(rows);
  }

  async queue(
    query: PageQueryDto & { status?: TicketStatus },
  ): Promise<Paginated<SupportTicketView>> {
    const where = { status: query.status ?? ('OPEN' as const) };
    const [rows, total] = await Promise.all([
      this.db.supportTicket.findMany({
        where,
        orderBy: { lastMessageAt: where.status === 'OPEN' ? 'asc' : 'desc' },
        ...pageArgs(query),
        select: ticketSelect,
      }) as Promise<TicketRow[]>,
      this.db.supportTicket.count({ where }),
    ]);
    return { items: await this.views(rows), page: query.page, pageSize: query.pageSize, total };
  }

  /** A ticket with its messages; `userId` limits it to the member's own tickets. */
  async detail(id: string, scope: { userId?: string } = {}): Promise<SupportTicketDetail> {
    const row = (await this.db.supportTicket.findFirst({
      where: { id, ...(scope.userId ? { userId: scope.userId } : {}) },
      select: ticketSelect,
    })) as TicketRow | null;
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'TICKET_NOT_FOUND', 'Ticket not found');
    const messages = await this.db.supportMessage.findMany({
      where: { ticketId: id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, body: true, fromStaff: true, authorId: true, createdAt: true },
    });
    const [view] = await this.views([row]);
    const staffNames = scope.userId
      ? new Map<string, PersonSummary>()
      : await this.directory.summaries(messages.filter((m) => m.fromStaff).map((m) => m.authorId));
    return {
      ...view!,
      messages: messages.map((m) => ({
        id: m.id,
        body: m.body,
        fromStaff: m.fromStaff,
        // Members see the support team; admins see which admin answered.
        authorName: m.fromStaff
          ? (staffNames.get(m.authorId)?.name ?? SUPPORT_NAME)
          : view!.member.name,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async memberReply(userId: string, id: string, body: string): Promise<SupportTicketDetail> {
    await this.detail(id, { userId });
    await this.db.$transaction([
      this.db.supportMessage.create({
        data: { ticketId: id, authorId: userId, fromStaff: false, body },
      }),
      this.db.supportTicket.update({
        where: { id },
        data: { status: 'OPEN', lastMessageAt: new Date(), closedAt: null },
      }),
    ]);
    return this.detail(id, { userId });
  }

  async staffReply(staffId: string, id: string, body: string): Promise<SupportTicketDetail> {
    const ticket = await this.detail(id);
    await this.db.$transaction([
      this.db.supportMessage.create({
        data: { ticketId: id, authorId: staffId, fromStaff: true, body },
      }),
      this.db.supportTicket.update({
        where: { id },
        data: { status: 'ANSWERED', lastMessageAt: new Date(), assignedToId: staffId },
      }),
    ]);
    const preview = body.length > PREVIEW_LENGTH ? `${body.slice(0, PREVIEW_LENGTH - 1)}…` : body;
    const email = await this.users.emailOf(ticket.member.userId);
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/support/${id}`;
    for (const channel of ['IN_APP', 'EMAIL'] as const) {
      if (channel === 'EMAIL' && !email) continue;
      await this.notifications.send(
        {
          channel,
          templateKey: 'admin.ticket_reply',
          recipient: { userId: ticket.member.userId, ...(email ? { email } : {}) },
          variables: { subject: ticket.subject, preview, link },
          data: { href: `/support/${id}` },
        },
        { dedupeKey: `ticket-reply-${id}-${Date.now()}-${channel.toLowerCase()}` },
      );
    }
    return this.detail(id);
  }

  async setStatus(
    id: string,
    status: TicketStatus,
    scope: { userId?: string } = {},
  ): Promise<SupportTicketDetail> {
    await this.detail(id, scope);
    await this.db.supportTicket.update({
      where: { id },
      data: { status, closedAt: status === 'CLOSED' ? new Date() : null },
    });
    return this.detail(id, scope);
  }

  async openCount(): Promise<number> {
    return this.db.supportTicket.count({ where: { status: 'OPEN' } });
  }

  async exportFor(userId: string) {
    const tickets = await this.mine(userId);
    return Promise.all(tickets.map((t) => this.detail(t.id, { userId })));
  }

  async eraseFor(userId: string): Promise<void> {
    await this.db.supportTicket.deleteMany({ where: { userId } });
  }

  private async views(rows: TicketRow[]): Promise<SupportTicketView[]> {
    const people = await this.directory.summaries(rows.map((r) => r.userId));
    return rows.map((row) => ({
      id: row.id,
      subject: row.subject,
      category: row.category as TicketCategory,
      status: row.status,
      member: people.get(row.userId) ?? {
        userId: row.userId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      },
      lastMessageAt: row.lastMessageAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
    }));
  }
}

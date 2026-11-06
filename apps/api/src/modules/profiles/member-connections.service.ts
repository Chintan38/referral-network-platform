import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  MemberConnectionState,
  MemberConnectionStatus,
  MemberConnectionView,
  PersonSummary,
} from '@rnp/shared';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ApiError,
  NotificationsService,
  PRISMA,
  RateLimiter,
  UsersService,
  type Db,
} from '../../core/index.js';

/** Connection requests one member may send per day. */
const REQUESTS_PER_DAY = 50;

const select = {
  id: true,
  requesterId: true,
  addresseeId: true,
  status: true,
  message: true,
  createdAt: true,
  respondedAt: true,
} as const;

type Row = {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: MemberConnectionStatus;
  message: string | null;
  createdAt: Date;
  respondedAt: Date | null;
};

function pair(a: string, b: string) {
  return a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
}

/**
 * Member-to-member connections: one member sends a request, the other accepts or declines.
 * Connected members see each other's "after connect" links. A declined request can be sent
 * again; either member can remove a connection.
 */
@Injectable()
export class MemberConnectionsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  /**
   * The viewer's request with the other member, if any. A declined request counts as none, so
   * either member may send a new one.
   */
  async stateBetween(viewerId: string, otherId: string): Promise<MemberConnectionState | null> {
    const row = (await this.db.memberConnection.findUnique({
      where: { userLowId_userHighId: pair(viewerId, otherId) },
      select,
    })) as Row | null;
    return row && row.status !== 'DECLINED' ? this.state(viewerId, row) : null;
  }

  async areConnected(userA: string, userB: string): Promise<boolean> {
    const row = await this.db.memberConnection.findUnique({
      where: { userLowId_userHighId: pair(userA, userB) },
      select: { status: true },
    });
    return row?.status === 'ACCEPTED';
  }

  async request(requesterId: string, addresseeId: string, message: string | null) {
    if (requesterId === addresseeId) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CONNECT_SELF', 'You cannot connect to yourself');
    }
    const addressee = (await this.users.profiles([addresseeId])).get(addresseeId);
    if (!addressee?.active) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'PERSON_NOT_FOUND', 'This member was not found');
    }
    const check = await this.rateLimiter.consume(
      `member-connect:${requesterId}`,
      REQUESTS_PER_DAY,
      86_400,
    );
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'You sent many connection requests today. Try again tomorrow.',
        { retryAfterSeconds: check.retryAfterSeconds },
      );
    }
    const key = pair(requesterId, addresseeId);
    const existing = (await this.db.memberConnection.findUnique({
      where: { userLowId_userHighId: key },
      select,
    })) as Row | null;
    if (existing?.status === 'ACCEPTED') {
      throw new ApiError(HttpStatus.CONFLICT, 'ALREADY_CONNECTED', 'You are already connected');
    }
    if (existing?.status === 'PENDING') {
      if (existing.requesterId === requesterId) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'REQUEST_PENDING',
          'Your request is waiting for an answer',
        );
      }
      // They had already asked us: sending a request back accepts theirs.
      return this.respond(requesterId, existing.id, 'ACCEPTED');
    }
    const data = {
      requesterId,
      addresseeId,
      status: 'PENDING' as const,
      message,
      respondedAt: null,
    };
    const row = existing
      ? await this.db.memberConnection.update({ where: { id: existing.id }, data, select })
      : await this.db.memberConnection.create({ data: { ...data, ...key }, select });
    const people = await this.directory.summaries([requesterId]);
    await this.notify(addresseeId, 'profiles.connection_request', people.get(requesterId), {
      path: '/member-connections',
      dedupeKey: `member-connect-${row.id}-${row.createdAt.getTime()}`,
    });
    return this.view(requesterId, row as Row);
  }

  async respond(
    userId: string,
    id: string,
    status: 'ACCEPTED' | 'DECLINED',
  ): Promise<MemberConnectionView> {
    const updated = await this.db.memberConnection.updateMany({
      where: { id, addresseeId: userId, status: 'PENDING' },
      data: { status, respondedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'REQUEST_NOT_FOUND',
        'This request was not found or was already answered',
      );
    }
    const row = (await this.db.memberConnection.findUniqueOrThrow({
      where: { id },
      select,
    })) as Row;
    if (status === 'ACCEPTED') {
      const people = await this.directory.summaries([userId]);
      await this.notify(row.requesterId, 'profiles.connection_accepted', people.get(userId), {
        path: `/people/${userId}`,
        dedupeKey: `member-accepted-${row.id}`,
      });
    }
    return this.view(userId, row);
  }

  /** Cancels a sent request or removes a connection. */
  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.db.memberConnection.deleteMany({
      where: {
        id,
        OR: [{ requesterId: userId }, { addresseeId: userId, status: 'ACCEPTED' }],
      },
    });
    if (deleted.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'REQUEST_NOT_FOUND', 'Connection not found');
    }
  }

  /** Received and sent requests and accepted connections, newest first. */
  async list(userId: string): Promise<MemberConnectionView[]> {
    const rows = (await this.db.memberConnection.findMany({
      where: {
        OR: [
          { requesterId: userId, status: { in: ['PENDING', 'ACCEPTED'] } },
          { addresseeId: userId, status: { in: ['PENDING', 'ACCEPTED'] } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      take: 500,
      select,
    })) as Row[];
    const others = rows.map((row) =>
      row.requesterId === userId ? row.addresseeId : row.requesterId,
    );
    const people = await this.directory.summaries(others);
    return rows
      .filter((row) => people.has(row.requesterId === userId ? row.addresseeId : row.requesterId))
      .map((row) => this.toView(userId, row, people));
  }

  async eraseFor(userId: string): Promise<void> {
    await this.db.memberConnection.deleteMany({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
    });
  }

  private state(viewerId: string, row: Row): MemberConnectionState {
    return {
      id: row.id,
      status: row.status,
      direction: row.requesterId === viewerId ? 'SENT' : 'RECEIVED',
    };
  }

  private async view(viewerId: string, row: Row): Promise<MemberConnectionView> {
    const otherId = row.requesterId === viewerId ? row.addresseeId : row.requesterId;
    return this.toView(viewerId, row, await this.directory.summaries([otherId]));
  }

  private toView(
    viewerId: string,
    row: Row,
    people: Map<string, PersonSummary>,
  ): MemberConnectionView {
    const otherId = row.requesterId === viewerId ? row.addresseeId : row.requesterId;
    return {
      ...this.state(viewerId, row),
      message: row.message,
      other: people.get(otherId) ?? {
        userId: otherId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      },
      createdAt: row.createdAt.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
    };
  }

  private async notify(
    userId: string,
    templateKey: string,
    from: PersonSummary | undefined,
    options: { path: string; dedupeKey: string },
  ): Promise<void> {
    const details = [from?.designation, from?.companyName].filter(Boolean).join(', ');
    const name = from ? (details ? `${from.name} (${details})` : from.name) : 'A member';
    await this.notifications.send(
      {
        channel: 'IN_APP',
        templateKey,
        recipient: { userId },
        variables: { memberName: name },
        data: { href: options.path },
      },
      { dedupeKey: options.dedupeKey },
    );
  }
}

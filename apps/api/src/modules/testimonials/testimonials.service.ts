import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  Outcome,
  PersonSummary,
  RatingSummary,
  TestimonialStatus,
  TestimonialView,
} from '@rnp/shared';
import {
  NETWORK_RELATIONS,
  PROFILE_DIRECTORY,
  type NetworkRelations,
  type ProfileDirectory,
  type TestimonialsReader,
} from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  EventBus,
  NotificationsService,
  PRISMA,
  type Db,
  type RequestMeta,
} from '../../core/index.js';

/** Testimonials featured on the home page at most. */
const FEATURED_LIMIT = 6;
const POSITIVE: Outcome[] = ['INTRO_DONE', 'BUSINESS_CLOSED'];

export interface TestimonialInput {
  introductionId: string;
  rating: number;
  text: string;
  dealValue?: number;
}

const select = {
  id: true,
  introductionId: true,
  authorId: true,
  subjectId: true,
  rating: true,
  text: true,
  dealValue: true,
  status: true,
  featured: true,
  createdAt: true,
  approvedAt: true,
} as const;

type Row = {
  id: string;
  introductionId: string;
  authorId: string;
  subjectId: string;
  rating: number;
  text: string;
  dealValue: number | null;
  status: TestimonialStatus;
  featured: boolean;
  createdAt: Date;
  approvedAt: Date | null;
};

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * Testimonials. Only the asker of an introduction that worked out can write one, about the
 * member who made it. Nothing shows on a profile until that member approves it.
 * Implements the TESTIMONIALS_READER contract.
 */
@Injectable()
export class TestimonialsService implements TestimonialsReader {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(NETWORK_RELATIONS) private readonly network: NetworkRelations,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly events: EventBus,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async create(authorId: string, input: TestimonialInput): Promise<TestimonialView> {
    const intro = await this.network.introduction(input.introductionId);
    if (!intro || intro.askerId !== authorId) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'INTRODUCTION_NOT_FOUND',
        'You can write a testimonial only for an introduction you asked for',
      );
    }
    if (!intro.askerOutcome || !POSITIVE.includes(intro.askerOutcome)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'OUTCOME_REQUIRED',
        'Record that the introduction was done (or closed business) first',
      );
    }
    let row: Row;
    try {
      row = await this.db.$transaction(async (tx) => {
        const created = (await tx.testimonial.create({
          data: {
            introductionId: intro.id,
            authorId,
            subjectId: intro.holderId,
            rating: input.rating,
            text: input.text,
            dealValue: input.dealValue ?? null,
          },
          select,
        })) as Row;
        await this.events.publish(
          tx,
          'testimonial.added',
          { testimonialId: created.id, authorId, subjectId: intro.holderId },
          { actorUserId: authorId, aggregateType: 'testimonial', aggregateId: created.id },
        );
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'TESTIMONIAL_EXISTS',
          'You already wrote a testimonial for this introduction',
        );
      }
      throw error;
    }
    const people = await this.directory.summaries([authorId, intro.holderId]);
    await this.notifications.send(
      {
        channel: 'IN_APP',
        templateKey: 'testimonials.received',
        recipient: { userId: intro.holderId },
        variables: { authorName: people.get(authorId)?.name ?? 'A member' },
        data: { href: '/testimonials' },
      },
      { dedupeKey: `testimonial-received-${row.id}` },
    );
    return this.toView(row, people);
  }

  async review(
    subjectId: string,
    id: string,
    status: 'APPROVED' | 'REJECTED',
  ): Promise<TestimonialView> {
    const row = await this.db.$transaction(async (tx) => {
      const updated = await tx.testimonial.updateMany({
        where: { id, subjectId, status: 'PENDING' },
        data: { status, approvedAt: status === 'APPROVED' ? new Date() : null },
      });
      if (updated.count === 0) {
        throw new ApiError(
          HttpStatus.NOT_FOUND,
          'TESTIMONIAL_NOT_FOUND',
          'This testimonial was not found or was already answered',
        );
      }
      const current = (await tx.testimonial.findUniqueOrThrow({ where: { id }, select })) as Row;
      if (status === 'APPROVED') {
        await this.events.publish(
          tx,
          'testimonial.approved',
          { testimonialId: id, authorId: current.authorId, subjectId, rating: current.rating },
          { actorUserId: subjectId, aggregateType: 'testimonial', aggregateId: id },
        );
      }
      return current;
    });
    return this.views([row]).then((views) => views[0]!);
  }

  async received(userId: string): Promise<TestimonialView[]> {
    const rows = (await this.db.testimonial.findMany({
      where: { subjectId: userId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      select,
    })) as Row[];
    return this.views(rows);
  }

  async written(userId: string): Promise<TestimonialView[]> {
    const rows = (await this.db.testimonial.findMany({
      where: { authorId: userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select,
    })) as Row[];
    return this.views(rows);
  }

  /** Approved testimonials about a member, as other members see them. */
  async about(userId: string): Promise<{ items: TestimonialView[]; rating: RatingSummary }> {
    const rows = (await this.db.testimonial.findMany({
      where: { subjectId: userId, status: 'APPROVED' },
      orderBy: { approvedAt: 'desc' },
      take: 50,
      select,
    })) as Row[];
    const ratings = await this.ratings([userId]);
    return { items: await this.views(rows), rating: ratings.get(userId)! };
  }

  async featured(): Promise<TestimonialView[]> {
    const rows = (await this.db.testimonial.findMany({
      where: { featured: true, status: 'APPROVED' },
      orderBy: { approvedAt: 'desc' },
      take: FEATURED_LIMIT,
      select,
    })) as Row[];
    return this.views(rows);
  }

  async listForAdmin(featured?: boolean): Promise<TestimonialView[]> {
    const rows = (await this.db.testimonial.findMany({
      where: { status: 'APPROVED', ...(featured === undefined ? {} : { featured }) },
      orderBy: { approvedAt: 'desc' },
      take: 200,
      select,
    })) as Row[];
    return this.views(rows);
  }

  async setFeatured(
    id: string,
    featured: boolean,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<TestimonialView> {
    const updated = await this.db.testimonial.updateMany({
      where: { id, status: 'APPROVED' },
      data: { featured },
    });
    if (updated.count === 0) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'TESTIMONIAL_NOT_FOUND',
        'Only approved testimonials can be featured',
      );
    }
    await this.audit.record({
      actorUserId,
      action: featured ? 'testimonials.featured' : 'testimonials.unfeatured',
      entityType: 'testimonial',
      entityId: id,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    const row = (await this.db.testimonial.findUniqueOrThrow({ where: { id }, select })) as Row;
    return this.views([row]).then((views) => views[0]!);
  }

  /** What moderators see: the text and rating, with the author responsible for it. */
  async moderationItem(id: string) {
    const row = (await this.db.testimonial.findUnique({ where: { id }, select })) as Row | null;
    if (!row) return null;
    const people = await this.directory.summaries([row.subjectId]);
    return {
      ownerId: row.authorId,
      title: `${row.rating} stars about ${people.get(row.subjectId)?.name ?? 'a member'}`,
      text: row.text,
      href: row.status === 'APPROVED' ? `/people/${row.subjectId}` : null,
      visible: row.status !== 'REJECTED',
    };
  }

  /** Moderation: removes the testimonial from the profile and the home page. */
  async hide(id: string): Promise<void> {
    await this.db.testimonial.updateMany({
      where: { id },
      data: { status: 'REJECTED', featured: false },
    });
  }

  async recentApprovedIds(limit: number): Promise<string[]> {
    const rows = await this.db.testimonial.findMany({
      where: { status: 'APPROVED' },
      orderBy: { approvedAt: 'desc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async approvedFor(
    userId: string,
    limit: number,
  ): Promise<Array<{ rating: number; text: string; authorName: string }>> {
    const { items } = await this.about(userId);
    return items
      .slice(0, limit)
      .map((t) => ({ rating: t.rating, text: t.text, authorName: t.author.name }));
  }

  async ratings(userIds: string[]): Promise<Map<string, RatingSummary>> {
    const ids = [...new Set(userIds)];
    const groups =
      ids.length === 0
        ? []
        : await this.db.testimonial.groupBy({
            by: ['subjectId'],
            where: { subjectId: { in: ids }, status: 'APPROVED' },
            _count: { _all: true },
            _avg: { rating: true },
          });
    const result = new Map<string, RatingSummary>();
    for (const id of ids) result.set(id, { count: 0, average: null });
    for (const g of groups) {
      result.set(g.subjectId, {
        count: g._count._all,
        average: g._avg.rating === null ? null : Math.round(g._avg.rating * 10) / 10,
      });
    }
    return result;
  }

  async exportFor(userId: string) {
    return { written: await this.written(userId), received: await this.received(userId) };
  }

  /** Testimonials by or about an erased member are deleted. */
  async eraseFor(userId: string): Promise<void> {
    await this.db.testimonial.deleteMany({
      where: { OR: [{ authorId: userId }, { subjectId: userId }] },
    });
  }

  private async views(rows: Row[]): Promise<TestimonialView[]> {
    const people = await this.directory.summaries(rows.flatMap((r) => [r.authorId, r.subjectId]));
    return rows.map((row) => this.toView(row, people));
  }

  private toView(row: Row, people: Map<string, PersonSummary>): TestimonialView {
    const person = (userId: string): PersonSummary =>
      people.get(userId) ?? {
        userId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      };
    return {
      id: row.id,
      introductionId: row.introductionId,
      author: person(row.authorId),
      subject: person(row.subjectId),
      rating: row.rating,
      text: row.text,
      dealValue: row.dealValue,
      status: row.status,
      featured: row.featured,
      createdAt: row.createdAt.toISOString(),
      approvedAt: row.approvedAt?.toISOString() ?? null,
    };
  }
}

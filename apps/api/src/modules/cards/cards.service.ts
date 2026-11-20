import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  buildVCard,
  cardContentSchema,
  cardUsernameProblem,
  type CardContent,
  type CardContentInput,
  type CardStatus,
  type MyCardView,
  type PublicCardView,
} from '@rnp/shared';
import {
  MASTER_DATA,
  POINTS_READER,
  PROFILE_DIRECTORY,
  TESTIMONIALS_READER,
  type MasterDataReader,
  type PointsReader,
  type ProfileDirectory,
  type TestimonialsReader,
} from '../../contracts/index.js';
import {
  ApiError,
  DB_NULL,
  ENV,
  FilesService,
  PRISMA,
  SettingsService,
  UsersService,
  type Db,
  type Env,
  type UploadedImageFile,
} from '../../core/index.js';
import { CardPlanService } from './card-plan.service.js';
import { fileIdsOf, ThemesService } from './themes.service.js';

const TESTIMONIALS_ON_CARD = 5;

const cardSelect = {
  id: true,
  ownerId: true,
  username: true,
  status: true,
  content: true,
  publishedAt: true,
  updatedAt: true,
  themeOverride: true,
  themeDraft: true,
  template: { select: { key: true, definition: true } },
} as const;

type CardRow = {
  id: string;
  ownerId: string;
  username: string;
  status: CardStatus;
  content: unknown;
  publishedAt: Date | null;
  updatedAt: Date;
  themeOverride: unknown;
  themeDraft: unknown;
  template: { key: string; definition: unknown };
};

export interface CardUpdate {
  username?: string;
  templateKey?: string;
  status?: CardStatus;
  content?: CardContentInput;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/** Turns zod problems into the API's validation error. */
function contentOrThrow(input: unknown): CardContent {
  const parsed = cardContentSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new ApiError(
    HttpStatus.BAD_REQUEST,
    'CARD_CONTENT_INVALID',
    'Some card details are not valid',
    {
      errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    },
  );
}

/**
 * Members' digital cards. One card per member for now; the content is validated by the shared
 * content schema and the look comes from a theme (or the member's own copy of one).
 */
@Injectable()
export class CardsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly themes: ThemesService,
    private readonly users: UsersService,
    private readonly files: FilesService,
    private readonly settings: SettingsService,
    private readonly moduleRef: ModuleRef,
    private readonly plan: CardPlanService,
  ) {}

  /** Points and testimonials are optional modules; resolved on use. */
  private optional<T>(token: symbol): T | null {
    try {
      return this.moduleRef.get<T>(token, { strict: false });
    } catch {
      return null;
    }
  }

  cardUrl(username: string): string {
    return `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/u/${username}`;
  }

  async mine(ownerId: string): Promise<MyCardView | null> {
    const row = (await this.db.card.findFirst({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
      select: cardSelect,
    })) as CardRow | null;
    return row ? this.toMine(row) : null;
  }

  async usernameAvailable(
    username: string,
  ): Promise<{ available: boolean; problem: string | null }> {
    const problem = cardUsernameProblem(username);
    if (problem) return { available: false, problem };
    const taken = await this.db.card.findFirst({
      where: { username, deletedAt: undefined },
      select: { id: true },
    });
    return { available: !taken, problem: taken ? 'This address is taken' : null };
  }

  /** Creates the member's card, filled in from their profile. */
  async create(
    ownerId: string,
    input: { username: string; templateKey?: string },
  ): Promise<MyCardView> {
    if (await this.mine(ownerId)) {
      throw new ApiError(HttpStatus.CONFLICT, 'CARD_EXISTS', 'You already have a card');
    }
    const problem = cardUsernameProblem(input.username);
    if (problem) throw new ApiError(HttpStatus.BAD_REQUEST, 'USERNAME_INVALID', problem);
    const templateKey =
      input.templateKey ?? ((await this.settings.getString('cards.default_theme')) || 'classic');
    const template = await this.themes.byKey(templateKey);
    if (template.isPremium) await this.plan.requirePro(ownerId, ['Premium themes']);
    const [people, profiles] = await Promise.all([
      this.directory.summaries([ownerId]),
      this.users.profiles([ownerId]),
    ]);
    const person = people.get(ownerId);
    const content = contentOrThrow({
      displayName: person?.name && person.name !== 'Member' ? person.name : undefined,
      designation: person?.designation ?? undefined,
      companyName: person?.companyName ?? undefined,
      photoFileId: profiles.get(ownerId)?.photoFileId ?? undefined,
    });
    try {
      await this.db.card.create({
        data: {
          ownerId,
          username: input.username,
          templateId: template.id,
          content: content as object,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(HttpStatus.CONFLICT, 'USERNAME_TAKEN', 'This address is taken');
      }
      throw error;
    }
    return (await this.mine(ownerId))!;
  }

  async update(ownerId: string, input: CardUpdate): Promise<MyCardView> {
    const card = await this.mine(ownerId);
    if (!card) throw this.noCard();
    const data: Record<string, unknown> = {};
    if (input.username !== undefined && input.username !== card.username) {
      const problem = cardUsernameProblem(input.username);
      if (problem) throw new ApiError(HttpStatus.BAD_REQUEST, 'USERNAME_INVALID', problem);
      data.username = input.username;
    }
    if (input.templateKey !== undefined && input.templateKey !== card.templateKey) {
      // Switching theme keeps all content: content and look are stored separately. Design
      // changes made to the old theme do not carry over.
      const template = await this.themes.byKey(input.templateKey);
      if (template.isPremium) await this.plan.requirePro(ownerId, ['Premium themes']);
      data.templateId = template.id;
      data.userThemeId = null;
      data.themeOverride = DB_NULL;
      data.themeDraft = DB_NULL;
      data.themeDraftAt = null;
    }
    if (input.content !== undefined) data.content = contentOrThrow(input.content) as object;
    if (input.status !== undefined && input.status !== card.status) {
      data.status = input.status;
      data.publishedAt = input.status === 'PUBLISHED' ? new Date() : null;
    }
    try {
      await this.db.card.update({ where: { id: card.id }, data });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(HttpStatus.CONFLICT, 'USERNAME_TAKEN', 'This address is taken');
      }
      throw error;
    }
    return (await this.mine(ownerId))!;
  }

  async upload(
    ownerId: string,
    file: UploadedImageFile,
  ): Promise<{ fileId: string; url: string; kind: 'image' | 'document' }> {
    if (!(await this.mine(ownerId))) throw this.noCard();
    const saved = await this.files.saveImageOrDocument(file);
    return { fileId: saved.id, url: `/v1/files/${saved.id}`, kind: saved.kind };
  }

  /**
   * The owner's card as visitors will see it, also while it is a draft. With `designDraft` the
   * unpublished design from the editor is shown instead of the published one.
   */
  async preview(ownerId: string, designDraft = false): Promise<PublicCardView> {
    const row = (await this.db.card.findFirst({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
      select: cardSelect,
    })) as CardRow | null;
    if (!row) throw this.noCard();
    return this.publicView(
      designDraft && row.themeDraft ? { ...row, themeOverride: row.themeDraft } : row,
    );
  }

  /** A published card, for its public page. */
  async byUsername(username: string): Promise<PublicCardView> {
    return this.publicView(await this.publishedRow(username));
  }

  async vcard(username: string): Promise<string> {
    const row = await this.publishedRow(username);
    const content = contentOrThrow(row.content);
    const base = this.env.PUBLIC_BASE_URL.replace(/\/$/, '');
    return buildVCard({
      content,
      url: this.cardUrl(row.username),
      photoUrl: content.photoFileId ? `${base}/v1/files/${content.photoFileId}` : null,
    });
  }

  /** Internal: the published card row with its owner, for leads, bookings and events. */
  async publishedCard(username: string): Promise<{
    id: string;
    ownerId: string;
    username: string;
    content: CardContent;
  }> {
    const row = await this.publishedRow(username);
    return {
      id: row.id,
      ownerId: row.ownerId,
      username: row.username,
      content: contentOrThrow(row.content),
    };
  }

  async cardIdOf(ownerId: string): Promise<string> {
    const card = await this.mine(ownerId);
    if (!card) throw this.noCard();
    return card.id;
  }

  /** What moderators see of a reported card. */
  async moderationItem(id: string) {
    const row = await this.db.card.findUnique({
      where: { id },
      select: { ownerId: true, username: true, status: true, content: true },
    });
    if (!row) return null;
    const content = cardContentSchema.safeParse(row.content);
    const c = content.success ? content.data : null;
    return {
      ownerId: row.ownerId,
      title: `/u/${row.username}${c?.displayName ? ` · ${c.displayName}` : ''}`,
      text: [c?.tagline, c?.about].filter(Boolean).join('\n'),
      href: row.status === 'PUBLISHED' ? `/u/${row.username}` : null,
      visible: row.status === 'PUBLISHED',
    };
  }

  /** Moderation: takes the card offline; the owner can fix and publish it again. */
  async unpublish(id: string): Promise<void> {
    await this.db.card.updateMany({ where: { id }, data: { status: 'DRAFT', publishedAt: null } });
  }

  async exportFor(ownerId: string) {
    return this.mine(ownerId);
  }

  /** Erasure: the card with its views, leads and bookings, the member's themes and orders. */
  async eraseFor(ownerId: string): Promise<void> {
    const cards = await this.db.card.findMany({
      where: { ownerId, deletedAt: undefined },
      select: { id: true, content: true },
    });
    await this.db.$transaction([
      this.db.nfcCard.updateMany({
        where: { cardId: { in: cards.map((c) => c.id) } },
        data: { cardId: null, status: 'DISABLED' },
      }),
      this.db.cardOrder.updateMany({
        where: { userId: ownerId },
        data: { shipping: DB_NULL, cardId: null },
      }),
      this.db.card.deleteMany({ where: { ownerId } }),
      this.db.userTheme.deleteMany({ where: { userId: ownerId } }),
    ]);
    for (const card of cards) {
      const parsed = cardContentSchema.safeParse(card.content);
      if (!parsed.success) continue;
      for (const id of fileIdsOf(parsed.data)) {
        if (id !== parsed.data.photoFileId) await this.files.remove(id);
      }
    }
  }

  private async publishedRow(username: string): Promise<CardRow> {
    const row = (await this.db.card.findFirst({
      where: { username, status: 'PUBLISHED' },
      select: cardSelect,
    })) as CardRow | null;
    if (!row)
      throw new ApiError(HttpStatus.NOT_FOUND, 'CARD_NOT_FOUND', 'This card does not exist');
    const owner = (await this.users.profiles([row.ownerId])).get(row.ownerId);
    if (!owner?.active) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'CARD_NOT_FOUND', 'This card does not exist');
    }
    return row;
  }

  private async publicView(row: CardRow): Promise<PublicCardView> {
    const content = contentOrThrow(row.content);
    const theme = this.themes.parse(row.themeOverride ?? row.template.definition);
    const points = content.show.level ? this.optional<PointsReader>(POINTS_READER) : null;
    const testimonials = content.show.testimonials
      ? this.optional<TestimonialsReader>(TESTIMONIALS_READER)
      : null;
    const [badges, summaries, profiles, ratings, latest] = await Promise.all([
      content.show.badges ? this.masterData.badges([row.ownerId]) : new Map(),
      points ? points.summaries([row.ownerId]) : new Map(),
      this.users.profiles([row.ownerId]),
      testimonials ? testimonials.ratings([row.ownerId]) : new Map(),
      testimonials ? testimonials.approvedFor(row.ownerId, TESTIMONIALS_ON_CARD) : [],
    ]);
    const mine = summaries.get(row.ownerId);
    return {
      username: row.username,
      url: this.cardUrl(row.username),
      content,
      files: Object.fromEntries(fileIdsOf(content).map((id) => [id, `/v1/files/${id}`])),
      theme,
      owner: {
        badges: (badges.get(row.ownerId) ?? []).filter((b: { verified: boolean }) => b.verified),
        level: mine?.level ?? null,
        points: mine?.points ?? null,
        verified: profiles.get(row.ownerId)?.verified ?? false,
        rating: ratings.get(row.ownerId) ?? null,
        testimonials: latest.map((t) => ({ rating: t.rating, text: t.text, author: t.authorName })),
      },
      demo: false,
    };
  }

  private toMine(row: CardRow): MyCardView {
    const content = contentOrThrow(row.content);
    return {
      id: row.id,
      username: row.username,
      status: row.status,
      templateKey: row.template.key,
      customDesign: row.themeOverride !== null,
      hasDesignDraft: row.themeDraft !== null,
      content,
      files: Object.fromEntries(fileIdsOf(content).map((id) => [id, `/v1/files/${id}`])),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private noCard(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'CARD_NOT_FOUND', 'Create your card first');
  }
}

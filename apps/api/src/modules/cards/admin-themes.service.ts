import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CARD_THEME_SCHEMA_VERSION,
  cardContentSchema,
  sanitizeCardCss,
  validateCardTheme,
  type AdminCardThemeDetail,
  type AdminCardThemeView,
  type CardContent,
  type CardTemplateStatus,
  type CardTheme,
  type CardThemeCategory,
  type CardThemeFile,
  type ThemeUsage,
} from '@rnp/shared';
import { ApiError, AuditService, DB_NULL, PRISMA, type Db } from '../../core/index.js';
import { ThemesService } from './themes.service.js';

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type AdminRow = {
  id: string;
  key: string;
  name: string;
  category: string;
  version: string;
  isPremium: boolean;
  status: CardTemplateStatus;
  featured: boolean;
  sortOrder: number;
  edited: boolean;
  definition: unknown;
  demoContent: unknown;
  updatedAt: Date;
};

const adminSelect = {
  id: true,
  key: true,
  name: true,
  category: true,
  version: true,
  isPremium: true,
  status: true,
  featured: true,
  sortOrder: true,
  edited: true,
  definition: true,
  demoContent: true,
  updatedAt: true,
} as const;

/** "1.2.3" → "1.2.4". */
function bumpPatch(version: string): string {
  const [major = 1, minor = 0, patch = 0] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The admin theme builder. Themes live in the database, so adding or changing one needs no
 * deployment. Every save keeps the previous version so it can be restored.
 */
@Injectable()
export class AdminThemesService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly themes: ThemesService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<AdminCardThemeView[]> {
    const rows = (await this.db.cardTemplate.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: adminSelect,
    })) as AdminRow[];
    const usage = await this.usage(rows.map((r) => r.id));
    return rows.map((r) => this.toView(r, usage.get(r.id)));
  }

  async detail(key: string): Promise<AdminCardThemeDetail> {
    const row = await this.row(key);
    const [usage, versions] = await Promise.all([
      this.usage([row.id]),
      this.db.cardTemplateVersion.findMany({
        where: { templateId: row.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, version: true, createdAt: true, createdById: true },
      }),
    ]);
    const demo = cardContentSchema.safeParse(row.demoContent);
    return {
      ...this.toView(row, usage.get(row.id)),
      theme: this.themes.parse(row.definition),
      demo: row.demoContent,
      files: demo.success ? this.themes.demoFiles(row.key, demo.data) : {},
      versions: versions.map((v) => ({
        id: v.id,
        version: v.version,
        createdAt: v.createdAt.toISOString(),
        createdBy: v.createdById,
      })),
    };
  }

  /** A new draft theme, blank or copied from another theme. */
  async create(
    adminId: string,
    input: { key: string; name: string; fromKey?: string },
  ): Promise<AdminCardThemeDetail> {
    this.checkKey(input.key);
    if (await this.db.cardTemplate.findFirst({ where: { key: input.key, deletedAt: undefined } })) {
      throw new ApiError(HttpStatus.CONFLICT, 'THEME_KEY_TAKEN', 'A theme with this key exists');
    }
    const source = await this.row(input.fromKey ?? 'classic');
    const base = this.themes.parse(source.definition);
    const theme: CardTheme = {
      ...base,
      meta: {
        ...base.meta,
        id: input.key,
        name: input.name,
        version: '1.0.0',
        author: 'Platform',
        previewImage: null,
      },
    };
    const max = await this.db.cardTemplate.aggregate({ _max: { sortOrder: true } });
    await this.db.cardTemplate.create({
      data: {
        key: input.key,
        ...this.columns(theme),
        status: 'DRAFT',
        sortOrder: (max._max.sortOrder ?? 0) + 10,
        definition: theme as object,
        demoContent: source.demoContent as object,
        createdById: adminId,
        edited: true,
      },
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.theme.create',
      entityType: 'card_template',
      entityId: input.key,
      metadata: { from: input.fromKey ?? 'classic' },
    });
    return this.detail(input.key);
  }

  /**
   * Saves a new version. The version number is raised automatically unless the admin set a
   * higher one; the previous version is kept.
   */
  async save(
    adminId: string,
    key: string,
    input: { theme: unknown; demo?: unknown },
  ): Promise<AdminCardThemeDetail> {
    const row = await this.row(key);
    const theme = this.validTheme(input.theme, key);
    const demo = input.demo === undefined ? null : this.validDemo(input.demo);
    if (compareVersions(theme.meta.version, row.version) <= 0) {
      theme.meta.version = bumpPatch(row.version);
    }
    await this.db.$transaction([
      this.db.cardTemplateVersion.create({
        data: {
          templateId: row.id,
          version: row.version,
          definition: row.definition as object,
          demoContent: row.demoContent as object,
          createdById: adminId,
        },
      }),
      this.db.cardTemplate.update({
        where: { id: row.id },
        data: {
          ...this.columns(theme),
          definition: theme as object,
          ...(demo ? { demoContent: demo as object } : {}),
          edited: true,
        },
      }),
    ]);
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.theme.update',
      entityType: 'card_template',
      entityId: key,
      metadata: { from: row.version, to: theme.meta.version },
    });
    return this.detail(key);
  }

  /** Publish, unpublish, feature or reorder. */
  async setState(
    adminId: string,
    key: string,
    input: { status?: CardTemplateStatus; featured?: boolean; sortOrder?: number },
  ): Promise<AdminCardThemeDetail> {
    const row = await this.row(key);
    if (input.status === 'DRAFT' && row.status === 'PUBLISHED') {
      // Cards keep a theme that is no longer offered; new cards cannot pick it.
      const defaultKey = 'classic';
      if (key === defaultKey) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'THEME_REQUIRED',
          'The default theme must stay published',
        );
      }
    }
    await this.db.cardTemplate.update({
      where: { id: row.id },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.featured !== undefined ? { featured: input.featured } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        edited: true,
      },
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.theme.state',
      entityType: 'card_template',
      entityId: key,
      metadata: input,
    });
    return this.detail(key);
  }

  async restore(adminId: string, key: string, versionId: string): Promise<AdminCardThemeDetail> {
    const row = await this.row(key);
    const version = await this.db.cardTemplateVersion.findFirst({
      where: { id: versionId, templateId: row.id },
    });
    if (!version)
      throw new ApiError(HttpStatus.NOT_FOUND, 'VERSION_NOT_FOUND', 'Version not found');
    const theme = this.validTheme(version.definition, key);
    theme.meta.version = row.version; // save() raises it
    return this.save(adminId, key, { theme, demo: version.demoContent });
  }

  /** Theme JSON file for download. */
  async export(key: string): Promise<CardThemeFile> {
    const row = await this.row(key);
    return {
      schemaVersion: CARD_THEME_SCHEMA_VERSION,
      theme: this.themes.parse(row.definition),
      demo: row.demoContent,
    };
  }

  /** Imports a theme file: a new draft theme, or a new version of an existing one. */
  async import(adminId: string, file: unknown): Promise<AdminCardThemeDetail> {
    const input = (file ?? {}) as Partial<CardThemeFile>;
    const raw = (input.theme ?? file) as { meta?: { id?: string } } | undefined;
    const key = raw?.meta?.id;
    if (!key) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'THEME_INVALID', 'The file has no theme meta.id', {
        errors: ['meta.id: required'],
      });
    }
    this.checkKey(key);
    const theme = this.validTheme(raw, key);
    const demo = input.demo !== undefined ? this.validDemo(input.demo) : null;
    const existing = await this.db.cardTemplate.findFirst({ where: { key }, select: { id: true } });
    if (existing) return this.save(adminId, key, { theme, ...(demo ? { demo } : {}) });
    const classic = await this.row('classic');
    const max = await this.db.cardTemplate.aggregate({ _max: { sortOrder: true } });
    await this.db.cardTemplate.create({
      data: {
        key,
        ...this.columns(theme),
        status: 'DRAFT',
        sortOrder: (max._max.sortOrder ?? 0) + 10,
        definition: theme as object,
        demoContent: (demo ?? classic.demoContent) as object,
        createdById: adminId,
        edited: true,
      },
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.theme.import',
      entityType: 'card_template',
      entityId: key,
      metadata: { version: theme.meta.version },
    });
    return this.detail(key);
  }

  /** Cards, published cards, customised cards and My Themes per template. */
  async usage(templateIds: string[]): Promise<Map<string, ThemeUsage>> {
    const [cards, published, customised, myThemes] = await Promise.all([
      this.db.card.groupBy({
        by: ['templateId'],
        where: { templateId: { in: templateIds } },
        _count: { _all: true },
      }),
      this.db.card.groupBy({
        by: ['templateId'],
        where: { templateId: { in: templateIds }, status: 'PUBLISHED' },
        _count: { _all: true },
      }),
      this.db.card.groupBy({
        by: ['templateId'],
        where: { templateId: { in: templateIds }, themeOverride: { not: DB_NULL } },
        _count: { _all: true },
      }),
      this.db.userTheme.groupBy({
        by: ['baseTemplateId'],
        where: { baseTemplateId: { in: templateIds } },
        _count: { _all: true },
      }),
    ]);
    const count = (
      list: Array<{ _count: { _all: number } } & Record<string, unknown>>,
      field: string,
      id: string,
    ) => list.find((r) => r[field] === id)?._count._all ?? 0;
    return new Map(
      templateIds.map((id) => [
        id,
        {
          cards: count(cards, 'templateId', id),
          published: count(published, 'templateId', id),
          customised: count(customised, 'templateId', id),
          myThemes: count(myThemes, 'baseTemplateId', id),
        },
      ]),
    );
  }

  /* Helpers */

  private validTheme(input: unknown, key: string): CardTheme {
    const result = validateCardTheme(input);
    if (!result.ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'THEME_INVALID', 'The theme is not valid', {
        errors: result.errors,
      });
    }
    const theme = result.theme;
    if (theme.meta.id !== key) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'THEME_INVALID', 'The theme id cannot change', {
        errors: [`meta.id: must stay "${key}"`],
      });
    }
    if (theme.custom) {
      const css = sanitizeCardCss(theme.custom.css).trim();
      theme.custom = css ? { css } : null;
    }
    return theme;
  }

  private validDemo(input: unknown): CardContent {
    const result = cardContentSchema.safeParse(input);
    if (!result.success) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'DEMO_INVALID', 'The demo content is not valid', {
        errors: result.error.issues.map((i) => `demo.${i.path.join('.')}: ${i.message}`),
      });
    }
    return result.data;
  }

  private checkKey(key: string): void {
    if (!KEY.test(key) || key.length < 2 || key.length > 60) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'THEME_KEY_INVALID',
        'Use 2 to 60 lowercase letters, digits and single hyphens for the key',
      );
    }
  }

  private columns(theme: CardTheme) {
    return {
      name: theme.meta.name,
      category: theme.meta.category as CardThemeCategory,
      version: theme.meta.version,
      isPremium: theme.meta.tier === 'premium',
    };
  }

  private async row(key: string): Promise<AdminRow> {
    const row = (await this.db.cardTemplate.findFirst({
      where: { key },
      select: adminSelect,
    })) as AdminRow | null;
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'THEME_NOT_FOUND', 'Theme not found');
    return row;
  }

  private toView(row: AdminRow, usage: ThemeUsage | undefined): AdminCardThemeView {
    const theme = row.definition as CardTheme;
    return {
      key: row.key,
      name: row.name,
      category: row.category as CardThemeCategory,
      tier: row.isPremium ? 'premium' : 'free',
      version: row.version,
      status: row.status,
      featured: row.featured,
      sortOrder: row.sortOrder,
      previewUrl: theme.meta?.previewImage ?? `/v1/public/card-themes/${row.key}/preview.svg`,
      edited: row.edited,
      usage: usage ?? { cards: 0, published: 0, customised: 0, myThemes: 0 },
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

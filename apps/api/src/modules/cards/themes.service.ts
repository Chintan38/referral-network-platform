import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  cardContentSchema,
  validateCardTheme,
  type CardContent,
  type CardTheme,
  type CardThemeCategory,
  type CardThemeDetail,
  type CardThemeSummary,
  type PublicCardView,
} from '@rnp/shared';
import { ApiError, ENV, PRISMA, type Db, type Env } from '../../core/index.js';
import { LAUNCH_THEMES } from './launch-themes.js';
import { demoAssetSvg, themePreviewSvg } from './theme-preview.js';

/** Fixed ids demo content uses for its pictures (see the theme JSON files). */
const DEMO_ID_PREFIX = '00000000-0000-4000-8000-';

function demoAssetName(fileId: string): string | null {
  if (!fileId.startsWith(DEMO_ID_PREFIX)) return null;
  const n = Number(fileId.slice(DEMO_ID_PREFIX.length));
  if (n === 1) return 'photo';
  if (n === 2) return 'logo';
  if (n === 3) return 'cover';
  if (n >= 10 && n < 20) return `gallery-${n - 10}`;
  if (n >= 20 && n < 70) return `product-${n - 20}`;
  return null;
}

/** True when version a is newer than b ("1.2.0" > "1.10.0" is false). */
function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

export const summarySelect = {
  id: true,
  key: true,
  name: true,
  category: true,
  version: true,
  isPremium: true,
  featured: true,
  definition: true,
} as const;

export type TemplateRow = {
  id: string;
  key: string;
  name: string;
  category: string;
  version: string;
  isPremium: boolean;
  featured: boolean;
  definition: unknown;
};

/**
 * The theme catalogue. Themes are JSON validated by the theme engine schema; the launch themes
 * come from files and are added by the seed, later themes are added by admins in the database.
 */
@Injectable()
export class ThemesService {
  private readonly logger = new Logger(ThemesService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Adds the launch themes, and updates a launch theme when its file has a newer version.
   * Themes edited by admins (created_by set) are never overwritten.
   */
  async seedLaunchThemes(): Promise<{ created: number; updated: number }> {
    let created = 0;
    let updated = 0;
    for (const file of LAUNCH_THEMES) {
      const theme = validateCardTheme(file.theme);
      if (!theme.ok) throw new Error(`Invalid launch theme: ${theme.errors.join('; ')}`);
      const demo = cardContentSchema.parse(file.demo);
      const t = theme.theme;
      const data = {
        name: t.meta.name,
        category: t.meta.category,
        version: t.meta.version,
        isPremium: t.meta.tier === 'premium',
        featured: file.featured,
        sortOrder: file.sortOrder,
        definition: t as object,
        demoContent: demo as object,
      };
      const existing = await this.db.cardTemplate.findFirst({
        where: { key: t.meta.id, deletedAt: undefined },
        select: { id: true, version: true, createdById: true, edited: true },
      });
      if (!existing) {
        await this.db.cardTemplate.create({ data: { key: t.meta.id, ...data } });
        created += 1;
      } else if (
        existing.createdById === null &&
        !existing.edited &&
        newer(t.meta.version, existing.version)
      ) {
        await this.db.cardTemplate.update({ where: { id: existing.id }, data });
        updated += 1;
      }
    }
    if (created || updated) this.logger.log(`Card themes: ${created} added, ${updated} updated`);
    return { created, updated };
  }

  async list(): Promise<CardThemeSummary[]> {
    const rows = (await this.db.cardTemplate.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: summarySelect,
    })) as TemplateRow[];
    return rows.map((row) => this.summary(row));
  }

  /** A published theme; `includeDrafts` also finds unpublished ones (previews for admins). */
  async detail(key: string, includeDrafts = false): Promise<CardThemeDetail> {
    const row = await this.db.cardTemplate.findFirst({
      where: { key, ...(includeDrafts ? {} : { status: 'PUBLISHED' as const }) },
      select: { ...summarySelect, demoContent: true },
    });
    if (!row) throw this.notFound();
    return {
      ...this.summary(row as TemplateRow),
      theme: this.parse(row.definition),
      demo: cardContentSchema.parse(row.demoContent),
    };
  }

  /** The template behind a key, for cards switching theme. */
  async byKey(key: string): Promise<{ id: string; key: string; isPremium: boolean }> {
    const row = await this.db.cardTemplate.findFirst({
      where: { key, status: 'PUBLISHED' },
      select: { id: true, key: true, isPremium: true },
    });
    if (!row) throw this.notFound();
    return row;
  }

  async previewSvg(key: string): Promise<string> {
    const detail = await this.detail(key, true);
    return themePreviewSvg(detail.theme, {
      name: detail.demo.displayName ?? 'Your Name',
      designation: detail.demo.designation ?? 'Designation',
    });
  }

  async demoAsset(key: string, asset: string): Promise<string> {
    if (!/^(photo|logo|cover|gallery-\d{1,2}|product-\d{1,2})$/.test(asset)) throw this.notFound();
    const detail = await this.detail(key, true);
    const gallery = /^gallery-(\d+)$/.exec(asset);
    const product = /^product-(\d+)$/.exec(asset);
    const label = gallery
      ? (detail.demo.gallery[Number(gallery[1])]?.caption ?? 'Gallery')
      : product
        ? (detail.demo.products[Number(product[1])]?.title ?? 'Product')
        : asset === 'cover'
          ? (detail.demo.companyName ?? detail.name)
          : asset === 'logo'
            ? (detail.demo.companyName ?? 'Logo')
            : (detail.demo.displayName ?? 'Name');
    return demoAssetSvg(detail.theme, asset, label);
  }

  /** The theme drawn with its demo content, as a card page would receive it. */
  async demoCard(key: string): Promise<PublicCardView> {
    const detail = await this.detail(key);
    const base = this.env.PUBLIC_BASE_URL.replace(/\/$/, '');
    return {
      username: `demo-${key}`,
      url: `${base}/themes/${key}`,
      content: detail.demo,
      files: this.demoFiles(key, detail.demo),
      theme: detail.theme,
      owner: {
        badges: [
          {
            groupId: 'demo',
            groupName: 'BNI',
            logoUrl: null,
            cityName: 'Vadodara',
            chapterName: 'Titans',
            verified: true,
          },
        ],
        level: 'GOLD',
        points: 420,
        verified: true,
        rating: { count: 18, average: 4.9 },
        testimonials: [
          {
            rating: 5,
            text: 'Introduced us to the right person within a week. Business closed in a month.',
            author: 'Rahul Shah',
          },
          { rating: 5, text: 'Prompt, professional and always helpful.', author: 'Meena Iyer' },
        ],
      },
      demo: true,
    };
  }

  /** URLs for the fixed demo picture ids. */
  demoFiles(key: string, content: CardContent): Record<string, string> {
    const files: Record<string, string> = {};
    for (const id of fileIdsOf(content)) {
      const asset = demoAssetName(id);
      if (asset) files[id] = `/v1/public/card-themes/${key}/demo/${asset}.svg`;
    }
    return files;
  }

  parse(definition: unknown): CardTheme {
    const result = validateCardTheme(definition);
    if (!result.ok) {
      throw new ApiError(HttpStatus.INTERNAL_SERVER_ERROR, 'THEME_INVALID', 'This theme is broken');
    }
    return result.theme;
  }

  summary(row: TemplateRow): CardThemeSummary {
    const theme = row.definition as CardTheme;
    return {
      key: row.key,
      name: row.name,
      category: row.category as CardThemeCategory,
      tags: theme.meta?.tags ?? [],
      tier: row.isPremium ? 'premium' : 'free',
      version: row.version,
      featured: row.featured,
      previewUrl: theme.meta?.previewImage ?? `/v1/public/card-themes/${row.key}/preview.svg`,
      description: theme.meta?.description ?? null,
    };
  }

  private notFound(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'THEME_NOT_FOUND', 'Theme not found');
  }
}

/** Every file id referenced by card content. */
export function fileIdsOf(content: CardContent): string[] {
  return [
    content.photoFileId,
    content.logoFileId,
    content.coverFileId,
    content.catalogFileId,
    ...content.gallery.map((g) => g.fileId),
    ...content.products.map((p) => p.imageFileId),
  ].filter((id): id is string => Boolean(id));
}

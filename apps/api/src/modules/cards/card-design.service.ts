import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  proChanges,
  sanitizeCardCss,
  validateCardTheme,
  type CardDesignView,
  type CardTheme,
  type MyThemeView,
} from '@rnp/shared';
import {
  ApiError,
  DB_NULL,
  FilesService,
  PRISMA,
  type Db,
  type UploadedImageFile,
} from '../../core/index.js';
import { CardPlanService } from './card-plan.service.js';
import { summarySelect, ThemesService, type TemplateRow } from './themes.service.js';

type DesignRow = {
  id: string;
  templateId: string;
  userThemeId: string | null;
  themeOverride: unknown;
  themeDraft: unknown;
  themeDraftAt: Date | null;
  template: TemplateRow;
};

const designSelect = {
  id: true,
  templateId: true,
  userThemeId: true,
  themeOverride: true,
  themeDraft: true,
  themeDraftAt: true,
  template: { select: summarySelect },
} as const;

/**
 * The member's theme editor: autosaved drafts, publishing a design (with plan checks), reset,
 * and saved copies ("My Themes"). The theme's meta always stays the base theme's.
 */
@Injectable()
export class CardDesignService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly themes: ThemesService,
    private readonly plan: CardPlanService,
    private readonly files: FilesService,
  ) {}

  async design(ownerId: string): Promise<CardDesignView> {
    return this.view(ownerId, await this.row(ownerId));
  }

  /** Autosave: stores the editor's work without changing what visitors see. */
  async saveDraft(ownerId: string, input: unknown): Promise<CardDesignView> {
    const row = await this.row(ownerId);
    const base = this.themes.parse(row.template.definition);
    const draft = this.memberTheme(base, input);
    await this.db.card.update({
      where: { id: row.id },
      data: { themeDraft: draft as object, themeDraftAt: new Date() },
    });
    return this.design(ownerId);
  }

  async discardDraft(ownerId: string): Promise<CardDesignView> {
    const row = await this.row(ownerId);
    await this.db.card.update({
      where: { id: row.id },
      data: { themeDraft: DB_NULL, themeDraftAt: null },
    });
    return this.design(ownerId);
  }

  /** Publishes the draft as the card's look. Pro features and premium themes need Pro. */
  async apply(ownerId: string): Promise<CardDesignView> {
    const row = await this.row(ownerId);
    if (!row.themeDraft) {
      throw new ApiError(HttpStatus.CONFLICT, 'NO_DESIGN_DRAFT', 'There are no changes to publish');
    }
    const base = this.themes.parse(row.template.definition);
    const draft = this.memberTheme(base, row.themeDraft);
    const needed = proChanges(base, draft);
    if (row.template.isPremium) needed.unshift('Premium themes');
    await this.plan.requirePro(ownerId, needed);
    const same = JSON.stringify(draft) === JSON.stringify(base);
    await this.db.card.update({
      where: { id: row.id },
      data: {
        themeOverride: same ? DB_NULL : (draft as object),
        themeDraft: DB_NULL,
        themeDraftAt: null,
      },
    });
    return this.design(ownerId);
  }

  /** Back to the theme as published by the platform; the draft is dropped too. */
  async reset(ownerId: string): Promise<CardDesignView> {
    const row = await this.row(ownerId);
    await this.db.card.update({
      where: { id: row.id },
      data: { themeOverride: DB_NULL, themeDraft: DB_NULL, themeDraftAt: null, userThemeId: null },
    });
    return this.design(ownerId);
  }

  /** A cover, background image or background video for the design. */
  async upload(
    ownerId: string,
    file: UploadedImageFile,
  ): Promise<{ fileId: string; url: string; kind: 'image' | 'video' }> {
    await this.row(ownerId);
    const saved = await this.files.saveImageOrVideo(file);
    return { fileId: saved.id, url: `/v1/files/${saved.id}`, kind: saved.kind };
  }

  /* My Themes */

  async myThemes(ownerId: string): Promise<MyThemeView[]> {
    const rows = await this.db.userTheme.findMany({
      where: { userId: ownerId },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        name: true,
        definition: true,
        updatedAt: true,
        baseTemplate: { select: { key: true, name: true } },
      },
    });
    return rows.flatMap((r) => {
      const theme = validateCardTheme(r.definition);
      if (!theme.ok) return [];
      return [
        {
          id: r.id,
          name: r.name,
          baseKey: r.baseTemplate.key,
          baseName: r.baseTemplate.name,
          theme: theme.theme,
          updatedAt: r.updatedAt.toISOString(),
        },
      ];
    });
  }

  /**
   * Saves a copy as a My Theme: of the editor draft, the applied design, a platform theme
   * ("duplicate a theme") or another My Theme.
   */
  async saveMyTheme(
    ownerId: string,
    input: {
      name: string;
      from: 'draft' | 'applied' | 'theme' | 'my-theme';
      key?: string;
      id?: string;
    },
  ): Promise<MyThemeView[]> {
    const plan = await this.plan.planFor(ownerId);
    const count = await this.db.userTheme.count({ where: { userId: ownerId } });
    if (count >= plan.maxMyThemes) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        plan.pro ? 'MY_THEMES_LIMIT' : 'PLAN_REQUIRED',
        plan.pro
          ? `You can keep up to ${plan.maxMyThemes} themes. Delete one first.`
          : `The free plan keeps ${plan.maxMyThemes} theme. Pro keeps more.`,
        { features: plan.pro ? [] : ['More saved themes'] },
      );
    }
    let baseTemplateId: string;
    let definition: unknown;
    if (input.from === 'theme') {
      const detail = await this.themes.detail(input.key ?? '');
      const t = await this.themes.byKey(detail.key);
      baseTemplateId = t.id;
      definition = detail.theme;
    } else if (input.from === 'my-theme') {
      const source = await this.db.userTheme.findFirst({
        where: { id: input.id ?? '', userId: ownerId },
        select: { baseTemplateId: true, definition: true },
      });
      if (!source) throw this.themeNotFound();
      baseTemplateId = source.baseTemplateId;
      definition = source.definition;
    } else {
      const row = await this.row(ownerId);
      baseTemplateId = row.templateId;
      definition =
        input.from === 'draft'
          ? (row.themeDraft ?? row.themeOverride ?? row.template.definition)
          : (row.themeOverride ?? row.template.definition);
    }
    await this.db.userTheme.create({
      data: {
        userId: ownerId,
        baseTemplateId,
        name: input.name,
        definition: this.themes.parse(definition) as object,
      },
    });
    return this.myThemes(ownerId);
  }

  async renameMyTheme(ownerId: string, id: string, name: string): Promise<MyThemeView[]> {
    const updated = await this.db.userTheme.updateMany({
      where: { id, userId: ownerId, deletedAt: null },
      data: { name },
    });
    if (!updated.count) throw this.themeNotFound();
    return this.myThemes(ownerId);
  }

  async deleteMyTheme(ownerId: string, id: string): Promise<MyThemeView[]> {
    const theme = await this.db.userTheme.findFirst({ where: { id, userId: ownerId } });
    if (!theme) throw this.themeNotFound();
    await this.db.$transaction([
      this.db.card.updateMany({ where: { userThemeId: id }, data: { userThemeId: null } }),
      this.db.userTheme.deleteMany({ where: { id } }),
    ]);
    return this.myThemes(ownerId);
  }

  /**
   * Opens a My Theme in the editor: the card switches to its base theme and the saved design
   * becomes the draft. Content is untouched; nothing visitors see changes until "apply".
   */
  async openMyTheme(ownerId: string, id: string): Promise<CardDesignView> {
    const theme = await this.db.userTheme.findFirst({
      where: { id, userId: ownerId },
      select: {
        id: true,
        definition: true,
        baseTemplateId: true,
        baseTemplate: { select: { key: true, status: true, deletedAt: true } },
      },
    });
    if (!theme) throw this.themeNotFound();
    const row = await this.row(ownerId);
    if (theme.baseTemplateId !== row.templateId) {
      if (theme.baseTemplate.status !== 'PUBLISHED') {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'THEME_UNAVAILABLE',
          'The theme this design is based on is no longer offered',
        );
      }
      // Switching base keeps the published look until the member applies the draft.
      const base = await this.themes.byKey(theme.baseTemplate.key);
      if (base.isPremium) await this.plan.requirePro(ownerId, ['Premium themes']);
    }
    const base = await this.db.cardTemplate.findUniqueOrThrow({
      where: { id: theme.baseTemplateId },
      select: { definition: true },
    });
    const draft = this.memberTheme(this.themes.parse(base.definition), theme.definition);
    await this.db.card.update({
      where: { id: row.id },
      data: {
        ...(theme.baseTemplateId !== row.templateId
          ? {
              templateId: theme.baseTemplateId,
              // The old override was made for another base theme; keep visitors' view stable
              // by freezing it until the draft is applied.
              themeOverride: (row.themeOverride ?? row.template.definition) as object,
            }
          : {}),
        userThemeId: theme.id,
        themeDraft: draft as object,
        themeDraftAt: new Date(),
      },
    });
    return this.design(ownerId);
  }

  /* Helpers */

  /** Validates a member's design and keeps the base theme's identity (meta) and safe CSS. */
  private memberTheme(base: CardTheme, input: unknown): CardTheme {
    const candidate =
      input && typeof input === 'object' ? { ...(input as object), meta: base.meta } : input;
    const result = validateCardTheme(candidate);
    if (!result.ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'THEME_INVALID', 'The design is not valid', {
        errors: result.errors,
      });
    }
    const theme = result.theme;
    if (theme.custom) {
      const css = sanitizeCardCss(theme.custom.css).trim();
      theme.custom = css ? { css } : null;
    }
    return theme;
  }

  private async row(ownerId: string): Promise<DesignRow> {
    const row = (await this.db.card.findFirst({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
      select: designSelect,
    })) as DesignRow | null;
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'CARD_NOT_FOUND', 'Create your card first');
    return row;
  }

  private async view(ownerId: string, row: DesignRow): Promise<CardDesignView> {
    const baseTheme = this.themes.parse(row.template.definition);
    const applied = row.themeOverride ? this.themes.parse(row.themeOverride) : baseTheme;
    const draftResult = row.themeDraft ? validateCardTheme(row.themeDraft) : null;
    const draft = draftResult?.ok ? draftResult.theme : null;
    const needed = draft ? proChanges(baseTheme, draft) : [];
    const plan = await this.plan.planFor(ownerId);
    if (draft && row.template.isPremium) needed.unshift('Premium themes');
    return {
      base: this.themes.summary(row.template),
      applied,
      baseTheme,
      draft,
      draftSavedAt: row.themeDraftAt?.toISOString() ?? null,
      draftProChanges: plan.pro ? [] : needed,
      myThemeId: row.userThemeId,
      plan,
    };
  }

  private themeNotFound(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'MY_THEME_NOT_FOUND', 'Saved theme not found');
  }
}

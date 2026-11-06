import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AskView,
  LookupItem,
  MagicAskClaimResult,
  MagicAskResult,
  SeniorityLevelItem,
  TargetView,
} from '@rnp/shared';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import {
  ApiError,
  CryptoService,
  PRISMA,
  RateLimiter,
  SettingsService,
  type Db,
} from '../../core/index.js';
import { AsksService } from './asks.service.js';
import { parseMagicQuery } from './magic-ask.parser.js';
import { MatchingService } from './matching.service.js';
import { networkSettings } from './network.manifest.js';
import { describeTarget } from './network.views.js';
import { strengthOf } from './scoring.js';

/** A typed company name must resemble a known company at least this much. */
const MIN_COMPANY_SCORE = 0.4;
/** Holders counted for a guest; the count is capped, not the search. */
const MAX_COUNTED_HOLDERS = 1000;

/** Another request turned the same search into an ask first. */
class AlreadyConverted extends Error {}

export interface MagicAskInput {
  query?: string;
  companyId?: string;
  departmentId?: string;
  minSeniorityLevelId?: string;
}

type GuestQueryRow = {
  id: string;
  query: string;
  companyId: string;
  departmentId: string | null;
  minSeniorityLevelId: string | null;
  claimedById: string | null;
  askId: string | null;
  expiresAt: Date;
};

const guestQuerySelect = {
  id: true,
  query: true,
  companyId: true,
  departmentId: true,
  minSeniorityLevelId: true,
  claimedById: true,
  askId: true,
  expiresAt: true,
} as const;

/**
 * The Magic Ask box. A guest types what they need; the API answers with the number of members
 * who can help and a strength label, never names. The search is saved under a random claim
 * token (only its hash is stored) and becomes an Ask after the guest signs in.
 */
@Injectable()
export class MagicAskService {
  private readonly logger = new Logger(MagicAskService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
    private readonly rateLimiter: RateLimiter,
    private readonly matching: MatchingService,
    private readonly asks: AsksService,
  ) {}

  async search(
    input: MagicAskInput,
    viewerId: string | null,
    ip: string | null,
  ): Promise<MagicAskResult> {
    const limit = await this.settings.getNumber(networkSettings.magicAskPerHour);
    const check = await this.rateLimiter.consume(`magic-ask:${ip ?? 'unknown'}`, limit, 3600);
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many searches. Try again later.',
        {
          retryAfterSeconds: check.retryAfterSeconds,
        },
      );
    }
    const query = input.query?.trim() ?? '';
    if (!query && !input.companyId) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'QUERY_REQUIRED',
        'Type who you need to reach, for example: Purchase manager at L&T',
      );
    }
    const target = await this.resolveTarget(input, query);
    if (!target) {
      return {
        query,
        parsed: null,
        matchCount: 0,
        strength: 'none',
        claimToken: null,
        claimExpiresAt: null,
      };
    }
    const candidates = await this.matching.candidates(
      {
        companyId: target.company.id,
        categoryId: null,
        cityId: null,
        departmentId: target.department?.id ?? null,
        minSeniorityLevelId: target.seniorityLevel?.id ?? null,
      },
      viewerId,
      MAX_COUNTED_HOLDERS,
    );
    const token = this.crypto.randomToken();
    const ttlDays = await this.settings.getNumber(networkSettings.guestQueryTtlDays);
    const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
    await this.db.guestQuery.create({
      data: {
        tokenHash: this.crypto.sha256(token),
        query: query || describeTarget(target),
        companyId: target.company.id,
        departmentId: target.department?.id ?? null,
        minSeniorityLevelId: target.seniorityLevel?.id ?? null,
        matchCount: candidates.length,
        expiresAt,
      },
    });
    return {
      query,
      parsed: target,
      matchCount: candidates.length,
      strength: strengthOf(candidates[0]?.score ?? null),
      claimToken: token,
      claimExpiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Attaches a saved search to the signed-in member and creates the Ask. When the member has
   * not added enough connections yet (give-to-get), the search stays attached and becomes an
   * Ask automatically once they have.
   */
  async claim(userId: string, token: string, purpose?: string): Promise<MagicAskClaimResult> {
    const row = (await this.db.guestQuery.findUnique({
      where: { tokenHash: this.crypto.sha256(token) },
      select: guestQuerySelect,
    })) as GuestQueryRow | null;
    if (
      !row ||
      row.expiresAt <= new Date() ||
      (row.claimedById !== null && row.claimedById !== userId)
    ) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'MAGIC_ASK_NOT_FOUND',
        'This search has expired. Search again from the home page.',
      );
    }
    const rule = await this.asks.giveToGet(userId);
    if (row.askId) {
      return {
        status: 'CREATED',
        ask: await this.asks.view(userId, row.askId),
        required: rule.required,
        current: rule.current,
      };
    }
    await this.db.guestQuery.update({
      where: { id: row.id },
      data: { claimedById: userId, claimedAt: new Date() },
    });
    if (!rule.canAsk) {
      return {
        status: 'NEEDS_CONNECTIONS',
        ask: null,
        required: rule.required,
        current: rule.current,
      };
    }
    try {
      const ask = await this.createAsk(userId, row, purpose);
      return { status: 'CREATED', ask, required: rule.required, current: rule.current };
    } catch (error) {
      if (!(error instanceof AlreadyConverted)) throw error;
      const linked = await this.db.guestQuery.findUniqueOrThrow({
        where: { id: row.id },
        select: { askId: true },
      });
      return {
        status: 'CREATED',
        ask: await this.asks.view(userId, linked.askId!),
        required: rule.required,
        current: rule.current,
      };
    }
  }

  /** Turns claimed searches into asks once the member meets the give-to-get rule. */
  async convertPendingClaims(userId: string): Promise<number> {
    const rule = await this.asks.giveToGet(userId);
    if (!rule.canAsk) return 0;
    const rows = (await this.db.guestQuery.findMany({
      where: { claimedById: userId, askId: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' },
      select: guestQuerySelect,
    })) as GuestQueryRow[];
    let created = 0;
    for (const row of rows) {
      try {
        await this.createAsk(userId, row);
        created += 1;
      } catch (error) {
        if (error instanceof AlreadyConverted) continue;
        if (error instanceof ApiError) {
          this.logger.warn(`Pending Magic Ask ${row.id} not converted: ${error.code}`);
          break;
        }
        throw error;
      }
    }
    return created;
  }

  /**
   * Creates the ask and links the search in one transaction. The conditional update makes a
   * concurrent second conversion (a claim racing the background hand-off) roll back.
   */
  private async createAsk(userId: string, row: GuestQueryRow, purpose?: string): Promise<AskView> {
    return this.asks.create(
      userId,
      {
        companyId: row.companyId,
        departmentId: row.departmentId,
        minSeniorityLevelId: row.minSeniorityLevelId,
        purpose: purpose ?? `Looking for an introduction: ${row.query}`,
      },
      'MAGIC_ASK',
      async (tx, askId) => {
        const linked = await tx.guestQuery.updateMany({
          where: { id: row.id, askId: null },
          data: { askId },
        });
        if (linked.count === 0) throw new AlreadyConverted();
      },
    );
  }

  private async resolveTarget(
    input: MagicAskInput,
    query: string,
  ): Promise<(TargetView & { company: LookupItem }) | null> {
    const lookups = await this.masterData.lookups();
    const parsed = query
      ? parseMagicQuery(query, lookups)
      : { department: null, seniorityLevel: null, companyText: '' };

    let company: LookupItem | null = null;
    if (input.companyId) {
      const live = await this.masterData.resolveCompany(input.companyId);
      company = live ? { id: live.id, name: live.name } : null;
    } else if (parsed.companyText.length >= 2) {
      const [best] = await this.masterData.searchCompanies(parsed.companyText, 1);
      if (best && best.score >= MIN_COMPANY_SCORE) company = { id: best.id, name: best.name };
    }
    if (!company) return null;

    const department = input.departmentId
      ? (lookups.departments.find((d) => d.id === input.departmentId) ?? null)
      : parsed.department;
    const seniorityLevel: SeniorityLevelItem | null = input.minSeniorityLevelId
      ? (lookups.seniorityLevels.find((l) => l.id === input.minSeniorityLevelId) ?? null)
      : parsed.seniorityLevel;
    return { company, category: null, city: null, department, seniorityLevel };
  }
}

import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AskView, ListedContactView } from '@rnp/shared';
import {
  MASTER_DATA,
  PROFILE_DIRECTORY,
  type ListedContact,
  type MasterDataReader,
  type ProfileDirectory,
} from '../../contracts/index.js';
import { ApiError, PRISMA, type Db } from '../../core/index.js';
import { AsksService } from './asks.service.js';
import { MatchingService } from './matching.service.js';

const listedSelect = {
  id: true,
  ownerId: true,
  companyId: true,
  categoryId: true,
  publicName: true,
} as const;

type ListedRow = {
  id: string;
  ownerId: string;
  companyId: string;
  categoryId: string | null;
  publicName: string | null;
};

/**
 * Contacts listed on the public Browse page. Listing is opt-in per connection, with the
 * contact's consent; only the name, company and category are ever shown. A visitor asks for an
 * introduction through the member who knows the contact: a direct request that the member
 * accepts or declines like any other.
 */
@Injectable()
export class BrowseService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly asks: AsksService,
    private readonly matching: MatchingService,
  ) {}

  private readonly listedWhere = { listedAt: { not: null }, visibility: 'MATCHING' as const };

  async search(query: {
    text?: string;
    companyIds: string[];
    categoryId?: string;
    limit: number;
  }): Promise<ListedContact[]> {
    const text = query.text?.trim();
    const rows = (await this.db.connection.findMany({
      where: {
        ...this.listedWhere,
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(text
          ? {
              OR: [
                { publicName: { contains: text, mode: 'insensitive' as const } },
                ...(query.companyIds.length > 0 ? [{ companyId: { in: query.companyIds } }] : []),
              ],
            }
          : {}),
      },
      orderBy: { listedAt: 'desc' },
      take: query.limit,
      select: listedSelect,
    })) as ListedRow[];
    return this.toContacts(rows);
  }

  /** A listed contact with the member who knows them, for signed-in members. */
  async contact(id: string): Promise<ListedContactView> {
    const row = await this.listedRow(id);
    const [contact] = await this.toContacts([row]);
    const people = await this.directory.summaries([row.ownerId]);
    const via = people.get(row.ownerId);
    if (!contact || !via) throw this.notListed();
    return {
      id: contact.id,
      name: contact.name,
      companyName: contact.companyName,
      category: contact.category,
      via,
    };
  }

  /**
   * Posts an ask for the contact's company and category and sends it straight to the member
   * who listed the contact. The usual rules apply (give-to-get, open ask limit); nobody else is
   * asked, and the member decides whether to make the introduction.
   */
  async requestIntroduction(askerId: string, id: string, purpose: string): Promise<AskView> {
    const row = await this.listedRow(id);
    if (row.ownerId === askerId) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'OWN_CONNECTION', 'This is your own connection');
    }
    const pending = await this.db.askMatch.count({
      where: { connectionId: id, status: 'PENDING', ask: { askerId } },
    });
    if (pending > 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'REQUEST_PENDING',
        'You already asked for this introduction. Wait for the member to answer.',
      );
    }
    const ask = await this.asks.create(
      askerId,
      { companyId: row.companyId, categoryId: row.categoryId, purpose },
      'DIRECT',
      undefined,
      { skipMatching: true },
    );
    await this.matching.offerToHolder(ask.id, row.ownerId, row.id);
    return this.asks.view(askerId, ask.id);
  }

  private async listedRow(id: string): Promise<ListedRow> {
    const row = (await this.db.connection.findFirst({
      where: { id, ...this.listedWhere },
      select: listedSelect,
    })) as ListedRow | null;
    if (!row?.publicName) throw this.notListed();
    return row;
  }

  private notListed(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'CONTACT_NOT_FOUND', 'This person is not listed');
  }

  private async toContacts(rows: ListedRow[]): Promise<ListedContact[]> {
    const [companies, lookups] = await Promise.all([
      this.masterData.companies(rows.map((row) => row.companyId)),
      this.masterData.lookups(),
    ]);
    const categories = new Map(lookups.businessCategories.map((c) => [c.id, c.name]));
    return rows.flatMap((row) => {
      const company = companies.get(row.companyId);
      if (!company || !row.publicName) return [];
      return [
        {
          id: row.id,
          name: row.publicName,
          companyName: company.name,
          category: row.categoryId ? (categories.get(row.categoryId) ?? null) : null,
          holderId: row.ownerId,
        },
      ];
    });
  }
}

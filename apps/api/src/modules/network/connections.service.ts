import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { ConnectionView, ConnectionVisibility } from '@rnp/shared';
import { randomUUID } from 'node:crypto';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import {
  ApiError,
  CryptoService,
  EventBus,
  pageArgs,
  PRISMA,
  type Db,
  type PageQueryDto,
  type Paginated,
} from '../../core/index.js';
import { MatchingService } from './matching.service.js';
import { NetworkViews, type ViewContext } from './network.views.js';

export interface ConnectionInput {
  companyId?: string;
  departmentId?: string | null;
  seniorityLevelId?: string | null;
  designation?: string | null;
  cityId?: string | null;
  address?: string | null;
  branch?: string | null;
  categoryId?: string | null;
  yearsKnown?: number | null;
  relationshipStrength?: number;
  notes?: string | null;
  visibility?: ConnectionVisibility;
  contactName?: string | null;
  contactPhone?: string | null;
  contactConsent?: boolean;
  /** List the contact on the public Browse page (name, company, category). */
  listInBrowse?: boolean;
  /** Required with listInBrowse: the contact agreed to be listed publicly. */
  listingConsent?: boolean;
}

export interface ConnectionListQuery extends PageQueryDto {
  q?: string;
  categoryId?: string;
}

/** Columns safe to read. The encrypted name is decrypted for the owner; the phone never is. */
const connectionSelect = {
  id: true,
  companyId: true,
  departmentId: true,
  seniorityLevelId: true,
  designation: true,
  cityId: true,
  address: true,
  branch: true,
  categoryId: true,
  yearsKnown: true,
  relationshipStrength: true,
  notes: true,
  visibility: true,
  contactNameEnc: true,
  contactPhoneEnc: true,
  consentRecordedAt: true,
  listedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ConnectionRow = {
  id: string;
  companyId: string;
  departmentId: string | null;
  seniorityLevelId: string | null;
  designation: string | null;
  cityId: string | null;
  address: string | null;
  branch: string | null;
  categoryId: string | null;
  yearsKnown: number | null;
  relationshipStrength: number;
  notes: string | null;
  visibility: ConnectionVisibility;
  contactNameEnc: string | null;
  contactPhoneEnc: string | null;
  consentRecordedAt: Date | null;
  listedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Encryption context binds a ciphertext to its row and column, so values cannot be swapped. */
export function contactContext(connectionId: string, field: 'name' | 'phone'): string {
  return `connections.${connectionId}.contact_${field}`;
}

/**
 * Connections (Gives). The optional contact name and phone are encrypted with AES-256-GCM.
 * Only the owner gets the name back, so they can recognise their own contacts; the phone is
 * never returned. Askers and admins see neither. Storing them requires the owner to confirm
 * the contact's consent.
 */
@Injectable()
export class ConnectionsService {
  private readonly logger = new Logger(ConnectionsService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly crypto: CryptoService,
    private readonly events: EventBus,
    private readonly matching: MatchingService,
    private readonly views: NetworkViews,
  ) {}

  async count(ownerId: string): Promise<number> {
    return this.db.connection.count({ where: { ownerId } });
  }

  /** The owner's connections, optionally filtered by business category or a search text. */
  async list(ownerId: string, query: ConnectionListQuery): Promise<Paginated<ConnectionView>> {
    const term = query.q?.trim();
    const companyIds = term
      ? (await this.masterData.searchCompanies(term, 25)).map((company) => company.id)
      : [];
    const where = {
      ownerId,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(term
        ? {
            OR: [
              { designation: { contains: term, mode: 'insensitive' as const } },
              { branch: { contains: term, mode: 'insensitive' as const } },
              { address: { contains: term, mode: 'insensitive' as const } },
              { notes: { contains: term, mode: 'insensitive' as const } },
              ...(companyIds.length > 0 ? [{ companyId: { in: companyIds } }] : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.connection.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        select: connectionSelect,
      }),
      this.db.connection.count({ where }),
    ]);
    const ctx = await this.views.context(rows.map((row) => row.companyId));
    return {
      items: rows.map((row) => this.toView(ctx, row as ConnectionRow)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(ownerId: string, id: string): Promise<ConnectionView> {
    const row = await this.find(ownerId, id);
    const ctx = await this.views.context([row.companyId]);
    return this.toView(ctx, row);
  }

  async create(ownerId: string, input: ConnectionInput): Promise<ConnectionView> {
    const target = await this.validTarget({
      companyId: input.companyId!,
      departmentId: input.departmentId ?? null,
      seniorityLevelId: input.seniorityLevelId ?? null,
      cityId: input.cityId ?? null,
      categoryId: input.categoryId ?? null,
    });
    const hasContact = Boolean(input.contactName || input.contactPhone);
    if (hasContact && input.contactConsent !== true) throw this.consentRequired();
    const listing = input.listInBrowse
      ? this.listing(
          input.contactName ?? null,
          input.visibility ?? 'MATCHING',
          input.listingConsent,
        )
      : { listedAt: null, publicName: null };
    const id = randomUUID();
    await this.db.$transaction(async (tx) => {
      await tx.connection.create({
        data: {
          id,
          ownerId,
          ...target,
          designation: input.designation ?? null,
          address: input.address ?? null,
          branch: input.branch ?? null,
          yearsKnown: input.yearsKnown ?? null,
          relationshipStrength: input.relationshipStrength ?? 3,
          notes: input.notes ?? null,
          visibility: input.visibility ?? 'MATCHING',
          contactNameEnc: input.contactName
            ? this.crypto.encrypt(input.contactName, contactContext(id, 'name'))
            : null,
          contactPhoneEnc: input.contactPhone
            ? this.crypto.encrypt(input.contactPhone, contactContext(id, 'phone'))
            : null,
          consentRecordedAt: hasContact ? new Date() : null,
          ...listing,
        },
      });
      await this.events.publish(
        tx,
        'connection.created',
        { connectionId: id, ownerId },
        { actorUserId: ownerId, aggregateType: 'connection', aggregateId: id },
      );
    });
    await this.matching.enqueueConnection(id);
    return this.get(ownerId, id);
  }

  async update(ownerId: string, id: string, input: ConnectionInput): Promise<ConnectionView> {
    const row = await this.find(ownerId, id);
    const pick = <K extends keyof ConnectionRow>(key: K & keyof ConnectionInput) =>
      (input[key] === undefined ? row[key] : input[key]) as ConnectionRow[K];
    const target = await this.validTarget({
      companyId: input.companyId ?? row.companyId,
      departmentId: pick('departmentId'),
      seniorityLevelId: pick('seniorityLevelId'),
      cityId: pick('cityId'),
      categoryId: pick('categoryId'),
    });
    const addsContact = Boolean(input.contactName || input.contactPhone);
    if (addsContact && input.contactConsent !== true) throw this.consentRequired();

    const nameEnc =
      input.contactName === undefined
        ? row.contactNameEnc
        : input.contactName === null
          ? null
          : this.crypto.encrypt(input.contactName, contactContext(id, 'name'));
    const phoneEnc =
      input.contactPhone === undefined
        ? row.contactPhoneEnc
        : input.contactPhone === null
          ? null
          : this.crypto.encrypt(input.contactPhone, contactContext(id, 'phone'));

    // Browse listing follows the name and visibility: it ends when either goes away.
    const name =
      input.contactName === undefined ? this.decryptName(row) : (input.contactName ?? null);
    const visibility = input.visibility ?? row.visibility;
    const unlisted = { listedAt: null, publicName: null };
    const listing =
      input.listInBrowse === false
        ? unlisted
        : input.listInBrowse === true && !row.listedAt
          ? this.listing(name, visibility, input.listingConsent) // a new opt-in: full checks
          : row.listedAt && name && visibility !== 'PRIVATE'
            ? { listedAt: row.listedAt, publicName: name }
            : unlisted;

    await this.db.connection.update({
      where: { id },
      data: {
        ...target,
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.branch !== undefined ? { branch: input.branch } : {}),
        ...(input.yearsKnown !== undefined ? { yearsKnown: input.yearsKnown } : {}),
        ...(input.relationshipStrength !== undefined
          ? { relationshipStrength: input.relationshipStrength }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.visibility ? { visibility: input.visibility } : {}),
        contactNameEnc: nameEnc,
        contactPhoneEnc: phoneEnc,
        consentRecordedAt:
          nameEnc || phoneEnc ? (addsContact ? new Date() : row.consentRecordedAt) : null,
        ...listing,
      },
    });
    if (input.visibility === 'PRIVATE') await this.withdrawPendingMatches(id);
    await this.matching.enqueueConnection(id);
    return this.get(ownerId, id);
  }

  /** Soft-deletes the connection, wipes its private details and withdraws pending requests. */
  async remove(ownerId: string, id: string): Promise<void> {
    await this.find(ownerId, id);
    await this.db.connection.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        contactNameEnc: null,
        contactPhoneEnc: null,
        notes: null,
        designation: null,
        address: null,
        branch: null,
        listedAt: null,
        publicName: null,
      },
    });
    await this.withdrawPendingMatches(id);
  }

  private async withdrawPendingMatches(connectionId: string): Promise<void> {
    await this.db.askMatch.updateMany({
      where: { connectionId, status: 'PENDING' },
      data: { status: 'WITHDRAWN', respondedAt: new Date() },
    });
  }

  private async find(ownerId: string, id: string): Promise<ConnectionRow> {
    const row = await this.db.connection.findFirst({
      where: { id, ownerId },
      select: connectionSelect,
    });
    if (!row)
      throw new ApiError(HttpStatus.NOT_FOUND, 'CONNECTION_NOT_FOUND', 'Connection not found');
    return row as ConnectionRow;
  }

  /** Checks master ids; stores the live company when the chosen one was merged. */
  private async validTarget(ids: {
    companyId: string;
    departmentId: string | null;
    seniorityLevelId: string | null;
    cityId: string | null;
    categoryId: string | null;
  }) {
    const [company, lookups] = await Promise.all([
      this.masterData.resolveCompany(ids.companyId),
      this.masterData.lookups(),
    ]);
    if (!company)
      throw new ApiError(HttpStatus.BAD_REQUEST, 'COMPANY_NOT_FOUND', 'Unknown company');
    if (ids.departmentId && !lookups.departments.some((d) => d.id === ids.departmentId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'DEPARTMENT_NOT_FOUND', 'Unknown department');
    }
    if (
      ids.seniorityLevelId &&
      !lookups.seniorityLevels.some((l) => l.id === ids.seniorityLevelId)
    ) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'SENIORITY_NOT_FOUND', 'Unknown seniority level');
    }
    if (ids.cityId && !lookups.cities.some((c) => c.id === ids.cityId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CITY_NOT_FOUND', 'Unknown city');
    }
    if (ids.categoryId && !lookups.businessCategories.some((c) => c.id === ids.categoryId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CATEGORY_NOT_FOUND', 'Unknown business category');
    }
    return { ...ids, companyId: company.id };
  }

  /**
   * Checks a request to list a contact on Browse: it needs the contact's name, must be used
   * for matching (introductions go through it) and needs the contact's consent.
   */
  private listing(
    name: string | null,
    visibility: ConnectionVisibility,
    consent: boolean | undefined,
  ): { listedAt: Date; publicName: string } {
    if (!name) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'LISTING_NAME_REQUIRED',
        "Add the person's name to list them in Browse",
      );
    }
    if (visibility === 'PRIVATE') {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'LISTING_NEEDS_MATCHING',
        'Turn on "Use this connection to answer asks" to list it in Browse',
      );
    }
    if (consent !== true) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'LISTING_CONSENT_REQUIRED',
        'Confirm that this person agreed to be listed publicly in Browse',
      );
    }
    return { listedAt: new Date(), publicName: name };
  }

  private consentRequired(): ApiError {
    return new ApiError(
      HttpStatus.BAD_REQUEST,
      'CONSENT_REQUIRED',
      'Confirm that this person agreed to you storing their name or phone number',
    );
  }

  /** The owner's own view. Never used for responses to anyone else. */
  private toView(ctx: ViewContext, row: ConnectionRow): ConnectionView {
    const target = this.views.target(ctx, row);
    return {
      id: row.id,
      ...target,
      company: target.company ?? { id: row.companyId, name: 'Unknown company' },
      contactName: this.decryptName(row),
      designation: row.designation,
      address: row.address,
      branch: row.branch,
      yearsKnown: row.yearsKnown,
      relationshipStrength: row.relationshipStrength,
      notes: row.notes,
      visibility: row.visibility,
      hasContactName: row.contactNameEnc !== null,
      hasContactPhone: row.contactPhoneEnc !== null,
      listedInBrowse: row.listedAt !== null,
      consentRecordedAt: row.consentRecordedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private decryptName(row: ConnectionRow): string | null {
    if (!row.contactNameEnc) return null;
    try {
      return this.crypto.decrypt(row.contactNameEnc, contactContext(row.id, 'name'));
    } catch (error) {
      // A rotated-away key or a tampered value: show the connection without the name.
      this.logger.warn(`Cannot decrypt contact name of ${row.id}: ${(error as Error).message}`);
      return null;
    }
  }

  async exportFor(ownerId: string) {
    const rows = await this.db.connection.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
      select: connectionSelect,
    });
    const ctx = await this.views.context(rows.map((row) => row.companyId));
    return rows.map((row) => this.toView(ctx, row as ConnectionRow));
  }
}

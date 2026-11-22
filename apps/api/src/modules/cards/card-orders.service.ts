import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CARD_ORDER_KIND_LABELS,
  CARD_ORDER_KINDS,
  CARD_ORDER_STATUS_LABELS,
  CARD_ORDER_TRANSITIONS,
  cardOrderInputSchema,
  cardOrderReference,
  orderAmountPaise,
  type AdminCardOrderView,
  type CardOrderInput,
  type CardOrderKind,
  type CardOrderOptions,
  type CardOrderStatus,
  type CardOrderView,
  type NfcCardStatus,
  type NfcCardView,
  type PersonSummary,
} from '@rnp/shared';
import { randomInt } from 'node:crypto';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  ENV,
  FilesService,
  NotificationsService,
  PRISMA,
  SettingsService,
  UsersService,
  type Db,
  type DbOrTx,
  type Env,
  type UploadedImageFile,
} from '../../core/index.js';

/** Letters and digits that cannot be mistaken for one another. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 8;

const PRICE_SETTINGS: Record<CardOrderKind, string> = {
  NFC: 'cards.price_nfc_paise',
  METAL: 'cards.price_metal_paise',
  EMBOSSED: 'cards.price_embossed_paise',
};

const KIND_DESCRIPTIONS: Record<CardOrderKind, string> = {
  NFC: 'A printed PVC card with an NFC chip. Tap it on a phone to open your digital card.',
  METAL: 'A laser-engraved metal card with an NFC chip.',
  EMBOSSED: 'A raised, embossed finish you can feel, with an NFC chip.',
};

type HistoryEntry = { status: CardOrderStatus; at: string; note: string | null };

const nfcSelect = {
  id: true,
  shortCode: true,
  status: true,
  tapCount: true,
  lastTapAt: true,
  orderId: true,
  order: { select: { userId: true } },
  card: { select: { username: true, ownerId: true, content: true } },
} as const;

type NfcRow = {
  id: string;
  shortCode: string;
  status: NfcCardStatus;
  tapCount: number;
  lastTapAt: Date | null;
  orderId: string | null;
  order: { userId: string } | null;
  card: { username: string; ownerId: string; content: unknown } | null;
};

const orderSelect = {
  id: true,
  userId: true,
  kind: true,
  quantity: true,
  status: true,
  amountPaise: true,
  design: true,
  shipping: true,
  organization: true,
  tracking: true,
  history: true,
  adminNote: true,
  createdAt: true,
  updatedAt: true,
  card: { select: { username: true } },
  nfcCards: { select: nfcSelect, orderBy: { createdAt: 'asc' as const } },
} as const;

type OrderRow = {
  id: string;
  userId: string;
  kind: CardOrderKind;
  quantity: number;
  status: CardOrderStatus;
  amountPaise: number | null;
  design: unknown;
  shipping: unknown;
  organization: unknown;
  tracking: string | null;
  history: unknown;
  adminNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  card: { username: string } | null;
  nfcCards: NfcRow[];
};

/**
 * Physical cards: NFC, metal and embossed orders (design, artwork upload, payment, tracking),
 * bulk orders for companies and chapters, and NFC chips that open a card through a short link
 * so the card behind a chip can be swapped without reprogramming it.
 */
@Injectable()
export class CardOrdersService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
  ) {}

  async options(): Promise<CardOrderOptions> {
    const kinds = await Promise.all(
      CARD_ORDER_KINDS.map(async (kind) => ({
        kind,
        label: CARD_ORDER_KIND_LABELS[kind],
        pricePaise: await this.settings.getNumber(PRICE_SETTINGS[kind]),
        description: KIND_DESCRIPTIONS[kind],
      })),
    );
    return {
      kinds,
      bulk: {
        fromQuantity: await this.settings.getNumber('cards.bulk_from_quantity'),
        discountPercent: await this.settings.getNumber('cards.bulk_discount_percent'),
      },
      paymentNote: await this.settings.getString('cards.order_payment_note'),
    };
  }

  /* Members */

  async create(userId: string, input: unknown): Promise<CardOrderView> {
    const parsed = cardOrderInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'ORDER_INVALID',
        'Some order details are not valid',
        {
          errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        },
      );
    }
    const order = parsed.data;
    const card = await this.db.card.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (order.design.source === 'card-theme' && !card) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'CARD_NOT_FOUND',
        'Create your digital card first, or upload your own design',
      );
    }
    const options = await this.options();
    const unit = options.kinds.find((k) => k.kind === order.kind)!.pricePaise;
    const amount = orderAmountPaise(unit, order.quantity, options.bulk);
    const history: HistoryEntry[] = [
      { status: 'AWAITING_PAYMENT', at: new Date().toISOString(), note: 'Order placed' },
    ];
    const created = await this.db.cardOrder.create({
      data: {
        userId,
        cardId: card?.id ?? null,
        kind: order.kind,
        quantity: order.quantity,
        design: order.design as object,
        shipping: order.shipping as object,
        ...(order.organization ? { organization: order.organization as object } : {}),
        status: 'AWAITING_PAYMENT',
        amountPaise: amount,
        history: history as object,
      },
      select: { id: true },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'cards.order.create',
      entityType: 'card_order',
      entityId: created.id,
      metadata: { kind: order.kind, quantity: order.quantity, amountPaise: amount },
    });
    return this.mineOne(userId, created.id);
  }

  async mine(userId: string): Promise<CardOrderView[]> {
    const rows = (await this.db.cardOrder.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: orderSelect,
    })) as OrderRow[];
    return rows.map((r) => this.toView(r, userId));
  }

  async mineOne(userId: string, id: string): Promise<CardOrderView> {
    const row = (await this.db.cardOrder.findFirst({
      where: { id, userId },
      select: orderSelect,
    })) as OrderRow | null;
    if (!row) throw this.orderNotFound();
    return this.toView(row, userId);
  }

  async cancel(userId: string, id: string): Promise<CardOrderView> {
    const row = await this.db.cardOrder.findFirst({
      where: { id, userId },
      select: { status: true, history: true },
    });
    if (!row) throw this.orderNotFound();
    if (row.status !== 'DRAFT' && row.status !== 'AWAITING_PAYMENT') {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ORDER_LOCKED',
        'This order is already paid. Contact support to change it.',
      );
    }
    await this.db.cardOrder.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        history: [
          ...(row.history as HistoryEntry[]),
          { status: 'CANCELLED', at: new Date().toISOString(), note: 'Cancelled by member' },
        ] as object,
      },
    });
    return this.mineOne(userId, id);
  }

  /** Artwork for an order: an image or a PDF. */
  async uploadArtwork(file: UploadedImageFile) {
    const saved = await this.files.saveImageOrDocument(file);
    return { fileId: saved.id, url: `/v1/files/${saved.id}`, kind: saved.kind };
  }

  /** NFC cards from my orders, and those that open my card. */
  async myNfcCards(userId: string): Promise<NfcCardView[]> {
    const rows = (await this.db.nfcCard.findMany({
      where: { OR: [{ order: { userId } }, { card: { ownerId: userId } }] },
      orderBy: { createdAt: 'asc' },
      select: nfcSelect,
    })) as NfcRow[];
    return rows.map((r) => this.toNfc(r, userId));
  }

  /**
   * Points a chip at a card (profile swap), unassigns or disables it. Whoever ordered the chip
   * may assign it; the member whose card it opens may disable it (a lost card).
   */
  async updateNfc(
    userId: string,
    id: string,
    input: { username?: string | null; status?: 'ACTIVE' | 'DISABLED' },
  ): Promise<NfcCardView[]> {
    const row = (await this.db.nfcCard.findFirst({
      where: { id },
      select: nfcSelect,
    })) as NfcRow | null;
    if (!row) throw this.nfcNotFound();
    const isOrderer = row.order?.userId === userId;
    const isHolder = row.card?.ownerId === userId;
    if (!isOrderer && !isHolder) throw this.nfcNotFound();
    if (input.username !== undefined && !isOrderer) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'NFC_NOT_YOURS',
        'Only the person who ordered this card can reassign it',
      );
    }
    if (input.status === 'ACTIVE' && !isOrderer && row.status === 'DISABLED') {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'NFC_NOT_YOURS',
        'Ask the person who ordered this card to turn it on again',
      );
    }
    await this.applyNfcChange(row, input);
    await this.audit.record({
      actorUserId: userId,
      action: 'cards.nfc.update',
      entityType: 'nfc_card',
      entityId: id,
      metadata: input,
    });
    return this.myNfcCards(userId);
  }

  /** Public: the card a chip opens. Counts the tap. */
  async resolveTap(shortCode: string): Promise<{ username: string }> {
    const row = await this.db.nfcCard.findFirst({
      where: { shortCode: shortCode.toLowerCase() },
      select: { id: true, status: true, card: { select: { username: true, status: true } } },
    });
    if (!row || row.status !== 'ACTIVE' || !row.card || row.card.status !== 'PUBLISHED') {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'NFC_NOT_ACTIVE',
        'This card is not linked to a digital card yet',
      );
    }
    await this.db.nfcCard.update({
      where: { id: row.id },
      data: { tapCount: { increment: 1 }, lastTapAt: new Date() },
    });
    return { username: row.card.username };
  }

  /* Paying through checkout (payments module) */

  /** What checkout sells for a card order: only the member's own order awaiting payment. */
  async payable(userId: string, orderId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
    const row = await this.db.cardOrder.findFirst({
      where: { id: orderId, userId, status: 'AWAITING_PAYMENT' },
      select: {
        id: true,
        kind: true,
        quantity: true,
        amountPaise: true,
        organization: true,
        createdAt: true,
      },
    });
    if (!row || !row.amountPaise) return null;
    const org = row.organization as { name?: string } | null;
    return {
      name: `${row.quantity} × ${CARD_ORDER_KIND_LABELS[row.kind]}`,
      description: `Card order ${cardOrderReference(row.id, row.createdAt)}${org?.name ? ` for ${org.name}` : ''}`,
      amountPaise: row.amountPaise,
    };
  }

  /** Called inside the payment transaction: the order goes to the paid queue. */
  async paidThroughCheckout(
    tx: DbOrTx,
    userId: string,
    orderId: string,
    payment: { number: string },
  ): Promise<void> {
    const row = await tx.cardOrder.findFirst({
      where: { id: orderId, userId },
      select: { status: true, history: true },
    });
    if (!row || row.status !== 'AWAITING_PAYMENT') return;
    await tx.cardOrder.update({
      where: { id: orderId },
      data: {
        status: 'PAID',
        history: [
          ...(row.history as HistoryEntry[]),
          { status: 'PAID', at: new Date().toISOString(), note: `Paid, payment ${payment.number}` },
        ] as object,
      },
    });
  }

  /** Refund of an order not yet printed cancels it; later ones are only noted. */
  async refundedThroughCheckout(tx: DbOrTx, userId: string, orderId: string): Promise<void> {
    const row = await tx.cardOrder.findFirst({
      where: { id: orderId, userId },
      select: { status: true, history: true },
    });
    if (!row) return;
    const cancel = row.status === 'PAID' || row.status === 'AWAITING_PAYMENT';
    await tx.cardOrder.update({
      where: { id: orderId },
      data: {
        ...(cancel ? { status: 'CANCELLED' as const } : {}),
        history: [
          ...(row.history as HistoryEntry[]),
          {
            status: cancel ? 'CANCELLED' : row.status,
            at: new Date().toISOString(),
            note: 'Payment refunded',
          },
        ] as object,
      },
    });
  }

  /* Admins */

  async adminList(status?: CardOrderStatus): Promise<AdminCardOrderView[]> {
    const rows = (await this.db.cardOrder.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: orderSelect,
    })) as OrderRow[];
    const people = await this.directory.summaries([...new Set(rows.map((r) => r.userId))]);
    return rows.map((r) => this.toAdmin(r, people.get(r.userId)));
  }

  async adminOne(id: string): Promise<AdminCardOrderView> {
    const row = (await this.db.cardOrder.findFirst({
      where: { id },
      select: orderSelect,
    })) as OrderRow | null;
    if (!row) throw this.orderNotFound();
    const people = await this.directory.summaries([row.userId]);
    return this.toAdmin(row, people.get(row.userId));
  }

  /**
   * Moves an order on. Production creates the NFC chips (a single card is linked to the
   * member's card straight away); delivery records the add-on on the card.
   */
  async adminUpdate(
    adminId: string,
    id: string,
    input: { status?: CardOrderStatus; tracking?: string; note?: string; adminNote?: string },
  ): Promise<AdminCardOrderView> {
    const row = await this.db.cardOrder.findFirst({
      where: { id },
      select: {
        id: true,
        userId: true,
        cardId: true,
        kind: true,
        quantity: true,
        status: true,
        history: true,
      },
    });
    if (!row) throw this.orderNotFound();
    const history = row.history as HistoryEntry[];
    const changing = input.status !== undefined && input.status !== row.status;
    if (changing && !CARD_ORDER_TRANSITIONS[row.status].includes(input.status!)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ORDER_STATUS_INVALID',
        `An order that is ${CARD_ORDER_STATUS_LABELS[row.status].toLowerCase()} cannot become ${CARD_ORDER_STATUS_LABELS[input.status!].toLowerCase()}`,
      );
    }
    if (changing && input.status === 'SHIPPED' && !input.tracking?.trim()) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'TRACKING_REQUIRED',
        'Add the courier tracking number',
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.cardOrder.update({
        where: { id },
        data: {
          ...(changing
            ? {
                status: input.status,
                history: [
                  ...history,
                  {
                    status: input.status,
                    at: new Date().toISOString(),
                    note: input.note?.trim() || null,
                  },
                ] as object,
              }
            : {}),
          ...(input.tracking !== undefined ? { tracking: input.tracking.trim() || null } : {}),
          ...(input.adminNote !== undefined ? { adminNote: input.adminNote.trim() || null } : {}),
        },
      });
      if (changing && input.status === 'IN_PRODUCTION') {
        const existing = await tx.nfcCard.count({ where: { orderId: id } });
        for (let i = existing; i < row.quantity; i += 1) {
          const single = row.quantity === 1 && row.cardId;
          await tx.nfcCard.create({
            data: {
              shortCode: await this.newShortCode(tx),
              orderId: id,
              cardId: single ? row.cardId : null,
              status: single ? 'ACTIVE' : 'UNASSIGNED',
            },
          });
        }
      }
      if (changing && input.status === 'DELIVERED' && row.cardId) {
        await tx.cardAddon.upsert({
          where: { cardId_addon: { cardId: row.cardId, addon: row.kind.toLowerCase() } },
          create: { cardId: row.cardId, addon: row.kind.toLowerCase() },
          update: { deletedAt: null },
        });
      }
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.order.update',
      entityType: 'card_order',
      entityId: id,
      metadata: { from: row.status, ...input },
    });
    if (changing) await this.notifyStatus(row.userId, id, input.status!, input.tracking);
    return this.adminOne(id);
  }

  /** Admins: write the chip id, reassign or disable any NFC card. */
  async adminUpdateNfc(
    adminId: string,
    id: string,
    input: { username?: string | null; status?: 'ACTIVE' | 'DISABLED'; chipUid?: string | null },
  ): Promise<NfcCardView> {
    const row = (await this.db.nfcCard.findFirst({
      where: { id },
      select: nfcSelect,
    })) as NfcRow | null;
    if (!row) throw this.nfcNotFound();
    if (input.chipUid !== undefined) {
      try {
        await this.db.nfcCard.update({
          where: { id },
          data: { chipUid: input.chipUid?.trim() || null },
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'P2002') {
          throw new ApiError(HttpStatus.CONFLICT, 'CHIP_IN_USE', 'Another card has this chip id');
        }
        throw error;
      }
    }
    await this.applyNfcChange(row, input);
    await this.audit.record({
      actorUserId: adminId,
      action: 'cards.nfc.admin-update',
      entityType: 'nfc_card',
      entityId: id,
      metadata: input,
    });
    const updated = (await this.db.nfcCard.findFirstOrThrow({
      where: { id },
      select: nfcSelect,
    })) as NfcRow;
    return this.toNfc(updated, adminId, true);
  }

  /* Helpers */

  private async applyNfcChange(
    row: NfcRow,
    input: { username?: string | null; status?: 'ACTIVE' | 'DISABLED' },
  ): Promise<void> {
    let cardId: string | null | undefined;
    if (input.username !== undefined) {
      if (input.username === null || input.username === '') {
        cardId = null;
      } else {
        const card = await this.db.card.findFirst({
          where: { username: input.username.trim().toLowerCase() },
          select: { id: true },
        });
        if (!card)
          throw new ApiError(HttpStatus.NOT_FOUND, 'CARD_NOT_FOUND', 'No card has this address');
        cardId = card.id;
      }
    }
    const linked = cardId !== undefined ? cardId : row.card ? 'linked' : null;
    let status: NfcCardStatus = input.status ?? row.status;
    if (input.status === undefined && cardId !== undefined && row.status !== 'DISABLED') {
      status = cardId ? 'ACTIVE' : 'UNASSIGNED';
    }
    if (status === 'ACTIVE' && !linked) status = 'UNASSIGNED';
    await this.db.nfcCard.update({
      where: { id: row.id },
      data: { ...(cardId !== undefined ? { cardId } : {}), status },
    });
  }

  private async newShortCode(tx: Pick<Db, 'nfcCard'>): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const code = Array.from(
        { length: CODE_LENGTH },
        () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
      ).join('');
      if (!(await tx.nfcCard.findFirst({ where: { shortCode: code, deletedAt: undefined } })))
        return code;
    }
    throw new Error('Could not create a unique NFC short code');
  }

  tapUrl(shortCode: string): string {
    return `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/t/${shortCode}`;
  }

  private toNfc(row: NfcRow, viewerId: string, admin = false): NfcCardView {
    const content = row.card?.content as { displayName?: string } | undefined;
    return {
      id: row.id,
      shortCode: row.shortCode,
      url: this.tapUrl(row.shortCode),
      status: row.status,
      username: row.card?.username ?? null,
      holderName: content?.displayName ?? null,
      orderId: row.orderId,
      taps: row.tapCount,
      lastTapAt: row.lastTapAt?.toISOString() ?? null,
      canAssign: admin || row.order?.userId === viewerId,
    };
  }

  private toView(row: OrderRow, viewerId: string, admin = false): CardOrderView {
    const design = row.design as CardOrderInput['design'];
    const fileIds = [design.logoFileId, design.frontFileId, design.backFileId].filter(
      (f): f is string => Boolean(f),
    );
    return {
      id: row.id,
      reference: cardOrderReference(row.id, row.createdAt),
      kind: row.kind,
      quantity: row.quantity,
      status: row.status,
      amountPaise: row.amountPaise,
      design,
      shipping: (row.shipping as CardOrderInput['shipping'] | null) ?? null,
      organization: (row.organization as CardOrderInput['organization'] | null) ?? null,
      tracking: row.tracking,
      files: Object.fromEntries(fileIds.map((id) => [id, `/v1/files/${id}`])),
      cardUsername: row.card?.username ?? null,
      nfcCards: row.nfcCards.map((n) => this.toNfc(n, viewerId, admin)),
      history: row.history as HistoryEntry[],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAdmin(row: OrderRow, member: PersonSummary | undefined): AdminCardOrderView {
    return {
      ...this.toView(row, '', true),
      member: member ?? {
        userId: row.userId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      },
      adminNote: row.adminNote,
    };
  }

  private async notifyStatus(
    userId: string,
    orderId: string,
    status: CardOrderStatus,
    tracking: string | undefined,
  ): Promise<void> {
    const [email, profile] = await Promise.all([
      this.users.emailOf(userId),
      this.users.profiles([userId]).then((m) => m.get(userId)),
    ]);
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/card/orders/${orderId}`;
    const variables = {
      status: CARD_ORDER_STATUS_LABELS[status],
      tracking: tracking?.trim() ? `Tracking number: ${tracking.trim()}` : '',
      link,
    };
    for (const channel of ['IN_APP', 'EMAIL'] as const) {
      if (channel === 'EMAIL' && (!email || profile?.emailNotifications === false)) continue;
      await this.notifications.send(
        {
          channel,
          templateKey: 'cards.order_status',
          recipient: { userId, ...(channel === 'EMAIL' && email ? { email } : {}) },
          variables,
          data: { href: `/card/orders/${orderId}` },
        },
        { dedupeKey: `card-order-${orderId}-${status}-${channel.toLowerCase()}` },
      );
    }
  }

  private orderNotFound(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found');
  }

  private nfcNotFound(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'NFC_NOT_FOUND', 'NFC card not found');
  }
}

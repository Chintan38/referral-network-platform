import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { stateName, type BillingDetails, type InvoiceView } from '@rnp/shared';
import PDFDocument from 'pdfkit';
import { ApiError, PRISMA, SettingsService, type Db, type DbOrTx } from '../../core/index.js';
import { paymentsSettings as S } from './payments.manifest.js';

interface Seller {
  name: string;
  gstin: string;
  address: string;
  state: string;
}

interface Line {
  description: string;
  sac: string;
  quantity: number;
  amountPaise: number;
}

interface Amounts {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstRate: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/** The next number of a series, gapless (row lock on the counter). */
export async function nextNumber(tx: DbOrTx, series: string): Promise<number> {
  const [row] = await tx.$queryRaw<Array<{ last: number }>>`
    INSERT INTO number_sequences (series, last) VALUES (${series}, 1)
    ON CONFLICT (series) DO UPDATE SET last = number_sequences.last + 1, updated_at = now()
    RETURNING last`;
  return row!.last;
}

/** Indian financial year of a date, for example "2026-27" (April to March, India time). */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000);
  const year = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const rest = r < 20 ? ONES[r]! : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} Hundred` : '', rest].filter(Boolean).join(' ');
}

/** Rupees in words, Indian numbering (lakh, crore): "Five Hundred Eighty Eight Rupees and ..." */
export function rupeesInWords(paise: number): string {
  let rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10_000_000);
  rupees %= 10_000_000;
  const lakh = Math.floor(rupees / 100_000);
  rupees %= 100_000;
  const thousand = Math.floor(rupees / 1000);
  rupees %= 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (rupees) parts.push(below1000(rupees));
  const words = parts.length ? parts.join(' ') : 'Zero';
  return `${words} Rupees${p ? ` and ${below1000(p)} Paise` : ''} Only`;
}

function money(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** GST tax invoices for paid orders, and their PDFs. */
@Injectable()
export class InvoicesService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly settings: SettingsService,
  ) {}

  /** Issues the invoice of a paid order (inside the payment transaction). */
  async issue(
    tx: DbOrTx,
    order: { id: string; userId: string; description: string; billing: unknown },
    at: Date,
  ): Promise<string> {
    const fy = financialYear(at);
    const n = await nextNumber(tx, `invoice-${fy}`);
    const number = `INV/${fy}/${String(n).padStart(5, '0')}`;
    const [name, gstin, address, state, sac] = await Promise.all([
      this.settings.getString(S.sellerName),
      this.settings.getString(S.sellerGstin),
      this.settings.getString(S.sellerAddress),
      this.settings.getString(S.sellerState),
      this.settings.getString(S.sacCode),
    ]);
    const seller: Seller = { name, gstin, address, state };
    await tx.invoice.create({
      data: {
        number,
        orderId: order.id,
        userId: order.userId,
        issuedAt: at,
        seller: seller as object,
        buyer: order.billing as object,
        lines: [{ description: order.description, sac, quantity: 1 }] as object,
      },
    });
    return number;
  }

  async listFor(userId: string): Promise<InvoiceView[]> {
    const rows = await this.db.invoice.findMany({
      where: { userId },
      orderBy: { issuedAt: 'desc' },
      include: { order: { select: { number: true, totalPaise: true, description: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      orderNumber: r.order.number,
      issuedAt: r.issuedAt.toISOString(),
      totalPaise: r.order.totalPaise,
      description: r.order.description,
    }));
  }

  /** The PDF of an invoice; members only get their own. */
  async pdf(id: string, userId: string | null): Promise<{ number: string; pdf: Buffer }> {
    const inv = await this.db.invoice.findFirst({
      where: { id, ...(userId ? { userId } : {}) },
      include: { order: true },
    });
    if (!inv) throw new ApiError(HttpStatus.NOT_FOUND, 'INVOICE_NOT_FOUND', 'Invoice not found');
    const o = inv.order;
    const amounts: Amounts = {
      subtotalPaise: o.subtotalPaise,
      discountPaise: o.discountPaise,
      taxablePaise: o.taxablePaise,
      gstRate: Number(o.gstRate),
      cgstPaise: o.cgstPaise,
      sgstPaise: o.sgstPaise,
      igstPaise: o.igstPaise,
      totalPaise: o.totalPaise,
    };
    const lines = (inv.lines as unknown as Line[]).map((l) => ({
      ...l,
      amountPaise: o.subtotalPaise,
    }));
    const pdf = await render({
      number: inv.number,
      issuedAt: inv.issuedAt,
      orderNumber: o.number,
      seller: inv.seller as unknown as Seller,
      buyer: inv.buyer as unknown as BillingDetails,
      lines,
      amounts,
      couponCode: o.couponCode,
    });
    return { number: inv.number, pdf };
  }
}

function render(data: {
  number: string;
  issuedAt: Date;
  orderNumber: string;
  seller: Seller;
  buyer: BillingDetails;
  lines: Line[];
  amounts: Amounts;
  couponCode: string | null;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: { Title: `Tax invoice ${data.number}` },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { seller, buyer, amounts: a } = data;
    const left = 48;
    const width = doc.page.width - 96;
    const date = data.issuedAt.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('TAX INVOICE', left, 48, { width, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(13).text(seller.name, left, 48);
    doc.font('Helvetica').fontSize(9).fillColor('#333');
    if (seller.address) doc.text(seller.address, { width: width / 2 });
    if (seller.gstin) doc.text(`GSTIN: ${seller.gstin}`);
    doc.text(`State: ${stateName(seller.state) ?? '-'} (${seller.state || '-'})`);

    doc.moveDown(1.2);
    const top = doc.y;
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(10).text('Bill to', left, top);
    doc.font('Helvetica').fontSize(9).text(buyer.name);
    if (buyer.address) doc.text(buyer.address, { width: width / 2 - 10 });
    if (buyer.gstin) doc.text(`GSTIN: ${buyer.gstin}`);
    doc.text(`Place of supply: ${stateName(buyer.state) ?? '-'} (${buyer.state})`);
    const meta = [
      ['Invoice number', data.number],
      ['Invoice date', date],
      ['Order number', data.orderNumber],
    ];
    meta.forEach(([k, v], i) => {
      doc.font('Helvetica-Bold').text(k!, left + width / 2, top + i * 14, { width: width / 4 });
      doc
        .font('Helvetica')
        .text(v!, left + (3 * width) / 4, top + i * 14, { width: width / 4, align: 'right' });
    });

    // Line items
    doc.y = Math.max(doc.y, top + 60) + 16;
    const cols = [left, left + 26, left + width - 230, left + width - 160, left + width - 100];
    const header = ['#', 'Description', 'SAC', 'Qty', 'Amount'];
    let y = doc.y;
    doc
      .rect(left, y - 4, width, 18)
      .fill('#f0f0f0')
      .fillColor('#000');
    doc.font('Helvetica-Bold').fontSize(9);
    header.forEach((h, i) =>
      doc.text(h, cols[i]!, y, {
        width: i === 4 ? 100 : (cols[i + 1] ?? left + width) - cols[i]! - 6,
        align: i === 4 ? 'right' : 'left',
      }),
    );
    y += 20;
    doc.font('Helvetica');
    data.lines.forEach((l, i) => {
      doc.text(String(i + 1), cols[0]!, y);
      doc.text(l.description, cols[1]!, y, { width: cols[2]! - cols[1]! - 6 });
      doc.text(l.sac, cols[2]!, y);
      doc.text(String(l.quantity), cols[3]!, y);
      doc.text(money(l.amountPaise), cols[4]!, y, { width: 100, align: 'right' });
      y = Math.max(doc.y, y + 14) + 4;
    });

    // Totals
    y += 8;
    const rows: Array<[string, string, boolean?]> = [['Subtotal', money(a.subtotalPaise)]];
    if (a.discountPaise > 0)
      rows.push([
        `Discount${data.couponCode ? ` (${data.couponCode})` : ''}`,
        `- ${money(a.discountPaise)}`,
      ]);
    rows.push(['Taxable value', money(a.taxablePaise)]);
    if (a.igstPaise > 0 || (a.cgstPaise === 0 && a.sgstPaise === 0)) {
      rows.push([`IGST @ ${a.gstRate}%`, money(a.igstPaise)]);
    } else {
      rows.push([`CGST @ ${a.gstRate / 2}%`, money(a.cgstPaise)]);
      rows.push([`SGST @ ${a.gstRate / 2}%`, money(a.sgstPaise)]);
    }
    rows.push(['Total', money(a.totalPaise), true]);
    for (const [label, value, bold] of rows) {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9);
      doc.text(label, left + width - 260, y, { width: 150 });
      doc.text(value, left + width - 110, y, { width: 110, align: 'right' });
      y += bold ? 18 : 14;
    }
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(`Amount in words: ${rupeesInWords(a.totalPaise)}`, left, y + 8, { width });
    doc.moveDown(2);
    doc
      .fillColor('#555')
      .fontSize(8)
      .text(
        'This is a computer-generated invoice and needs no signature. Prices exclude GST; GST is charged as shown above.',
        { width },
      );
    doc.end();
  });
}

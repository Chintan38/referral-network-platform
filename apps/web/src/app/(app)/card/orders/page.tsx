'use client';

import {
  CARD_ORDER_KIND_LABELS,
  cardOrderInputSchema,
  orderAmountPaise,
  type CardOrderKind,
  type CardOrderOptions,
  type CardOrderView,
  type NfcCardView,
} from '@rnp/shared';
import { Upload } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { NfcList, OrderStatusBadge, rupees, type NfcChange } from '@/components/card/nfc-list';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type UploadResult = { fileId: string; url: string; kind: 'image' | 'document' };

function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function FilePick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: UploadResult | null;
  onChange: (u: UploadResult | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium hover:bg-accent">
          <Upload className="size-4" aria-hidden="true" />
          {busy ? 'Uploading…' : value ? 'Replace' : 'Upload'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setError(null);
              try {
                const form = new FormData();
                form.append('file', file, file.name);
                onChange(
                  await api.request<UploadResult>('POST', '/v1/cards/orders/uploads', { form }),
                );
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {value ? (
          <>
            <a className="text-sm underline" href={value.url} target="_blank" rel="noreferrer">
              {value.kind === 'document' ? 'PDF uploaded' : 'Picture uploaded'}
            </a>
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
              Remove
            </Button>
          </>
        ) : null}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

function OrderForm({
  options,
  onOrdered,
}: {
  options: CardOrderOptions;
  onOrdered: (order: CardOrderView) => void;
}) {
  const [kind, setKind] = useState<CardOrderKind>('NFC');
  const [quantity, setQuantity] = useState(1);
  const [source, setSource] = useState<'card-theme' | 'upload'>('card-theme');
  const [nameOnCard, setNameOnCard] = useState('');
  const [titleOnCard, setTitleOnCard] = useState('');
  const [notes, setNotes] = useState('');
  const [logo, setLogo] = useState<UploadResult | null>(null);
  const [front, setFront] = useState<UploadResult | null>(null);
  const [back, setBack] = useState<UploadResult | null>(null);
  const [orgType, setOrgType] = useState<'company' | 'chapter'>('company');
  const [orgName, setOrgName] = useState('');
  const [shipping, setShipping] = useState({
    name: '',
    phone: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    pincode: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unit = options.kinds.find((k) => k.kind === kind)?.pricePaise ?? 0;
  const total = orderAmountPaise(unit, quantity, options.bulk);
  const discounted = quantity >= options.bulk.fromQuantity && options.bulk.discountPercent > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const body = {
      kind,
      quantity,
      design: {
        source,
        nameOnCard: nameOnCard.trim(),
        ...(titleOnCard.trim() ? { titleOnCard: titleOnCard.trim() } : {}),
        ...(logo ? { logoFileId: logo.fileId } : {}),
        ...(front ? { frontFileId: front.fileId } : {}),
        ...(back ? { backFileId: back.fileId } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
      shipping: { ...shipping, line2: shipping.line2.trim() || undefined },
      ...(quantity > 1 ? { organization: { type: orgType, name: orgName.trim() } } : {}),
    };
    const parsed = cardOrderInputSchema.safeParse(body);
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('. '));
      return;
    }
    setBusy(true);
    try {
      onOrdered(await api.post<CardOrderView>('/v1/cards/orders', parsed.data));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const ship = (key: keyof typeof shipping) => ({
    id: `ship-${key}`,
    value: shipping[key],
    onChange: (e: { target: { value: string } }) =>
      setShipping((s) => ({ ...s, [key]: e.target.value })),
  });

  return (
    <form className="space-y-5" onSubmit={(e) => void submit(e)}>
      <Panel className="space-y-4">
        <h2 className="font-semibold">1. Card type</h2>
        <div role="radiogroup" aria-label="Card type" className="grid gap-3 sm:grid-cols-3">
          {options.kinds.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="radio"
              aria-checked={kind === k.kind}
              onClick={() => setKind(k.kind)}
              className={cn(
                'rounded-[var(--radius-panel)] border-2 p-3 text-left',
                kind === k.kind ? 'border-brand bg-brand/5' : 'border-line bg-surface',
              )}
            >
              <span className="block font-medium">{k.label}</span>
              <span className="block text-lg font-semibold">{rupees(k.pricePaise)}</span>
              <span className="mt-1 block text-sm text-muted">{k.description}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            id="qty"
            label="How many"
            hint={`${options.bulk.discountPercent}% off from ${options.bulk.fromQuantity} cards`}
          >
            <Input
              id="qty"
              type="number"
              min={1}
              max={500}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
            />
          </Field>
          {quantity > 1 ? (
            <div className="grid grid-cols-[120px_1fr] gap-2">
              <Field id="org-type" label="For a">
                <Select
                  id="org-type"
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value as never)}
                >
                  <option value="company">Company</option>
                  <option value="chapter">Chapter</option>
                </Select>
              </Field>
              <Field id="org-name" label="Name">
                <Input
                  id="org-name"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  required
                />
              </Field>
            </div>
          ) : null}
        </div>
        {quantity > 1 ? (
          <p className="text-sm text-muted">
            You get one NFC chip per card. After printing you link each chip to a member&apos;s
            digital card, and you can swap it to another member later.
          </p>
        ) : null}
      </Panel>

      <Panel className="space-y-4">
        <h2 className="font-semibold">2. Design</h2>
        <div role="radiogroup" aria-label="Design" className="flex flex-wrap gap-2">
          {(
            [
              ['card-theme', 'Print from my digital card theme'],
              ['upload', 'Upload my own artwork'],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={source === value}
              onClick={() => setSource(value)}
              className={cn(
                'h-9 rounded-full border px-4 text-sm font-medium',
                source === value ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="name-on-card" label="Name printed on the card">
            <Input
              id="name-on-card"
              value={nameOnCard}
              onChange={(e) => setNameOnCard(e.target.value)}
              required
              minLength={2}
              maxLength={60}
            />
          </Field>
          <Field id="title-on-card" label="Title or company (optional)">
            <Input
              id="title-on-card"
              value={titleOnCard}
              onChange={(e) => setTitleOnCard(e.target.value)}
              maxLength={80}
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FilePick label="Logo" value={logo} onChange={setLogo} />
          {source === 'upload' ? (
            <>
              <FilePick label="Front artwork" value={front} onChange={setFront} />
              <FilePick label="Back artwork (optional)" value={back} onChange={setBack} />
            </>
          ) : null}
        </div>
        <Field id="notes" label="Notes for the designer (optional)">
          <Textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
          />
        </Field>
      </Panel>

      <Panel className="space-y-4">
        <h2 className="font-semibold">3. Delivery address</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="ship-name" label="Name">
            <Input {...ship('name')} required autoComplete="name" />
          </Field>
          <Field id="ship-phone" label="Phone">
            <Input {...ship('phone')} type="tel" required autoComplete="tel" />
          </Field>
          <Field id="ship-line1" label="Address">
            <Input {...ship('line1')} required autoComplete="address-line1" />
          </Field>
          <Field id="ship-line2" label="Address line 2 (optional)">
            <Input {...ship('line2')} autoComplete="address-line2" />
          </Field>
          <Field id="ship-city" label="City">
            <Input {...ship('city')} required autoComplete="address-level2" />
          </Field>
          <Field id="ship-state" label="State">
            <Input {...ship('state')} required autoComplete="address-level1" />
          </Field>
          <Field id="ship-pincode" label="PIN code">
            <Input {...ship('pincode')} inputMode="numeric" required autoComplete="postal-code" />
          </Field>
        </div>
      </Panel>

      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">Total {rupees(total)}</p>
          <p className="text-sm text-muted">
            {quantity} × {CARD_ORDER_KIND_LABELS[kind]}
            {discounted ? `, ${options.bulk.discountPercent}% bulk discount` : ''}.{' '}
            {options.paymentNote}
          </p>
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? 'Placing order…' : 'Place order'}
        </Button>
      </Panel>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </form>
  );
}

/** Order NFC, metal or embossed cards; see orders and NFC chips. */
export default function CardOrdersPage() {
  const options = useApi(() => api.get<CardOrderOptions>('/v1/cards/order-options'), []);
  const orders = useApi(() => api.get<{ items: CardOrderView[] }>('/v1/cards/orders'), []);
  const nfc = useApi(() => api.get<{ items: NfcCardView[] }>('/v1/cards/nfc'), []);
  const [ordering, setOrdering] = useState(false);
  const [placed, setPlaced] = useState<CardOrderView | null>(null);

  const changeNfc = async (id: string, change: NfcChange) => {
    await api.patch(`/v1/cards/nfc/${id}`, change);
    await nfc.reload();
  };

  return (
    <>
      <PageHeader
        title="Physical cards"
        description="NFC cards open your digital card with one tap on any phone. Order for yourself, or in bulk for your company or chapter."
        actions={
          !ordering ? (
            <Button onClick={() => setOrdering(true)}>Order cards</Button>
          ) : (
            <Button variant="outline" onClick={() => setOrdering(false)}>
              Back to my orders
            </Button>
          )
        }
      />
      {placed ? (
        <Alert tone="success" className="mb-4">
          Order {placed.reference} placed for {rupees(placed.amountPaise)}.{' '}
          <Link className="underline" href={`/card/orders/${placed.id}`}>
            See the order
          </Link>
        </Alert>
      ) : null}
      {ordering ? (
        options.error ? (
          <ErrorState error={options.error} onRetry={() => void options.reload()} />
        ) : !options.data ? (
          <LoadingList rows={3} />
        ) : (
          <OrderForm
            options={options.data}
            onOrdered={(order) => {
              setPlaced(order);
              setOrdering(false);
              void orders.reload();
            }}
          />
        )
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="orders-title">
            <h2 id="orders-title" className="mb-3 font-semibold">
              My orders
            </h2>
            {orders.error ? (
              <ErrorState error={orders.error} onRetry={() => void orders.reload()} />
            ) : !orders.data ? (
              <LoadingList rows={2} />
            ) : orders.data.items.length === 0 ? (
              <EmptyState
                title="No orders yet"
                action={<Button onClick={() => setOrdering(true)}>Order cards</Button>}
              >
                Order a card with an NFC chip that opens your digital card.
              </EmptyState>
            ) : (
              <ul className="space-y-2">
                {orders.data.items.map((o) => (
                  <li key={o.id}>
                    <Link
                      href={`/card/orders/${o.id}`}
                      className="block rounded-[var(--radius-panel)] border border-line bg-surface p-4 hover:bg-accent"
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {o.reference} · {o.quantity} × {CARD_ORDER_KIND_LABELS[o.kind]}
                        </span>
                        <OrderStatusBadge status={o.status} />
                      </span>
                      <span className="mt-1 block text-sm text-muted">
                        {rupees(o.amountPaise)}
                        {o.organization ? ` · ${o.organization.name}` : ''} · ordered{' '}
                        {new Date(o.createdAt).toLocaleDateString('en-IN')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="nfc-title">
            <h2 id="nfc-title" className="mb-3 font-semibold">
              My NFC cards
            </h2>
            {nfc.error ? (
              <ErrorState error={nfc.error} onRetry={() => void nfc.reload()} />
            ) : !nfc.data ? (
              <LoadingList rows={1} />
            ) : nfc.data.items.length === 0 ? (
              <p className="text-muted">NFC chips appear here once your order goes to printing.</p>
            ) : (
              <NfcList cards={nfc.data.items} onChange={changeNfc} />
            )}
          </section>
        </div>
      )}
    </>
  );
}

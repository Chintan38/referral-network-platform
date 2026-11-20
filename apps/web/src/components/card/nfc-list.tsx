'use client';

import type { CardOrderStatus, NfcCardView } from '@rnp/shared';
import { CARD_ORDER_STATUS_LABELS } from '@rnp/shared';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/use-api';

export const ORDER_TONE: Record<
  CardOrderStatus,
  'neutral' | 'warning' | 'brand' | 'success' | 'danger'
> = {
  DRAFT: 'neutral',
  AWAITING_PAYMENT: 'warning',
  PAID: 'brand',
  IN_PRODUCTION: 'brand',
  SHIPPED: 'brand',
  DELIVERED: 'success',
  CANCELLED: 'neutral',
};

export function OrderStatusBadge({ status }: { status: CardOrderStatus }) {
  return <Badge tone={ORDER_TONE[status]}>{CARD_ORDER_STATUS_LABELS[status]}</Badge>;
}

export function rupees(paise: number | null): string {
  if (paise === null) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}

const NFC_TONE = { UNASSIGNED: 'neutral', ACTIVE: 'success', DISABLED: 'danger' } as const;
const NFC_LABEL = { UNASSIGNED: 'Not linked', ACTIVE: 'Active', DISABLED: 'Turned off' } as const;

export type NfcChange = {
  username?: string | null;
  status?: 'ACTIVE' | 'DISABLED';
  chipUid?: string | null;
};

function NfcRow({
  card,
  onChange,
  admin,
}: {
  card: NfcCardView;
  onChange: (id: string, change: NfcChange) => Promise<void>;
  admin: boolean;
}) {
  const [username, setUsername] = useState(card.username ?? '');
  const [chip, setChip] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (change: NfcChange) => {
    setBusy(true);
    setError(null);
    try {
      await onChange(card.id, change);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-sm">{card.url}</span>
        <Badge tone={NFC_TONE[card.status]}>{NFC_LABEL[card.status]}</Badge>
      </div>
      <p className="text-sm text-muted">
        {card.username ? (
          <>
            Opens{' '}
            <a className="underline" href={`/u/${card.username}`} target="_blank" rel="noreferrer">
              /u/{card.username}
            </a>
            {card.holderName ? ` (${card.holderName})` : ''}.{' '}
          </>
        ) : (
          'Not linked to a card yet. '
        )}
        {card.taps} {card.taps === 1 ? 'tap' : 'taps'}
        {card.lastTapAt ? `, last on ${new Date(card.lastTapAt).toLocaleDateString('en-IN')}` : ''}.
      </p>
      <div className="flex flex-wrap gap-2">
        {card.canAssign ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run({ username: username.trim() || null });
            }}
          >
            <Input
              aria-label="Card address the chip opens"
              placeholder="card address, e.g. asha-mehta"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              className="min-w-40"
            />
            <Button type="submit" size="sm" variant="outline" disabled={busy}>
              {card.username ? 'Swap card' : 'Link'}
            </Button>
          </form>
        ) : null}
        {card.status === 'DISABLED' ? (
          card.canAssign ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run({ status: 'ACTIVE' })}
            >
              Turn on
            </Button>
          ) : null
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run({ status: 'DISABLED' })}
          >
            Turn off (lost card)
          </Button>
        )}
      </div>
      {admin ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ chipUid: chip.trim() || null });
          }}
        >
          <Input
            aria-label="Chip serial number"
            placeholder="Chip serial number, e.g. 04:A2:7F:1B"
            value={chip}
            onChange={(e) => setChip(e.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            Save chip id
          </Button>
        </form>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </li>
  );
}

/** NFC chips with link, swap and turn-off controls. */
export function NfcList({
  cards,
  onChange,
  admin = false,
}: {
  cards: NfcCardView[];
  onChange: (id: string, change: NfcChange) => Promise<void>;
  admin?: boolean;
}) {
  return (
    <ul className="space-y-2">
      {cards.map((c) => (
        <NfcRow key={c.id} card={c} onChange={onChange} admin={admin} />
      ))}
    </ul>
  );
}

'use client';

/* eslint-disable @next/next/no-img-element */
import { CARD_ORDER_KIND_LABELS, CARD_ORDER_STATUS_LABELS, type CardOrderView } from '@rnp/shared';
import type { ReactNode } from 'react';
import { NfcList, OrderStatusBadge, rupees, type NfcChange } from './nfc-list';
import { Panel } from '@/components/states';

function FileLink({
  label,
  id,
  files,
}: {
  label: string;
  id: string | undefined;
  files: Record<string, string>;
}) {
  const url = id ? files[id] : undefined;
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block space-y-1 text-sm">
      <img
        src={url}
        alt=""
        className="h-20 w-32 rounded border border-line object-contain"
        onError={(e) => (e.currentTarget.style.display = 'none')}
      />
      <span className="underline">{label}</span>
    </a>
  );
}

/** An order's design, delivery, status history and NFC chips. */
export function OrderDetails({
  order,
  onNfcChange,
  admin = false,
  extra,
}: {
  order: CardOrderView;
  onNfcChange: (id: string, change: NfcChange) => Promise<void>;
  admin?: boolean;
  extra?: ReactNode;
}) {
  const d = order.design;
  const s = order.shipping;
  return (
    <div className="space-y-4">
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-semibold">
            {order.quantity} × {CARD_ORDER_KIND_LABELS[order.kind]}
          </p>
          <p className="text-sm text-muted">
            {rupees(order.amountPaise)}
            {order.organization
              ? ` · for ${order.organization.type} ${order.organization.name}`
              : ''}
          </p>
        </div>
        <OrderStatusBadge status={order.status} />
      </Panel>
      {extra}
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="space-y-2">
          <h2 className="font-semibold">Design</h2>
          <p>
            {d.source === 'card-theme' ? 'Printed from the digital card theme' : 'Own artwork'}
            {order.cardUsername ? (
              <>
                {' '}
                (
                <a
                  className="underline"
                  href={`/u/${order.cardUsername}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  /u/{order.cardUsername}
                </a>
                )
              </>
            ) : null}
          </p>
          <p>
            <span className="text-muted">Name on card:</span> {d.nameOnCard}
            {d.titleOnCard ? `, ${d.titleOnCard}` : ''}
          </p>
          {d.notes ? <p className="whitespace-pre-line text-sm">{d.notes}</p> : null}
          <div className="flex flex-wrap gap-3">
            <FileLink label="Logo" id={d.logoFileId} files={order.files} />
            <FileLink label="Front" id={d.frontFileId} files={order.files} />
            <FileLink label="Back" id={d.backFileId} files={order.files} />
          </div>
        </Panel>
        <Panel className="space-y-2">
          <h2 className="font-semibold">Delivery</h2>
          {s ? (
            <address className="not-italic">
              {s.name}, {s.phone}
              <br />
              {s.line1}
              {s.line2 ? `, ${s.line2}` : ''}
              <br />
              {s.city}, {s.state} {s.pincode}
            </address>
          ) : (
            <p className="text-muted">Address removed.</p>
          )}
          {order.tracking ? (
            <p>
              <span className="text-muted">Tracking number:</span> {order.tracking}
            </p>
          ) : null}
        </Panel>
      </div>
      <Panel className="space-y-2">
        <h2 className="font-semibold">Progress</h2>
        <ol className="space-y-1.5">
          {order.history.map((h, i) => (
            <li key={i} className="flex flex-wrap gap-x-3 text-sm">
              <span className="font-medium">{CARD_ORDER_STATUS_LABELS[h.status]}</span>
              <span className="text-muted">
                {new Date(h.at).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
              {h.note ? <span>{h.note}</span> : null}
            </li>
          ))}
        </ol>
      </Panel>
      {order.nfcCards.length > 0 ? (
        <Panel className="space-y-3">
          <h2 className="font-semibold">NFC chips ({order.nfcCards.length})</h2>
          <p className="text-sm text-muted">
            Each chip opens a short link, so you can point it at another card at any time without
            reprogramming it.
          </p>
          <NfcList cards={order.nfcCards} onChange={onNfcChange} admin={admin} />
        </Panel>
      ) : null}
    </div>
  );
}

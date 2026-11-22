'use client';

import { formatRupees, type CouponInput, type CouponView, type PlanView } from '@rnp/shared';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** Whether a date has passed (read outside render bodies). */
function hasExpired(iso: string | null): boolean {
  return iso !== null && Date.parse(iso) < Date.now();
}

function describe(c: Pick<CouponView, 'type' | 'value'>): string {
  return c.type === 'PERCENT' ? `${c.value}% off` : `${formatRupees(c.value)} off`;
}

function CreateCoupon({ plans, onSaved }: { plans: PlanView[]; onSaved: () => void }) {
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<CouponInput['type']>('PERCENT');
  const [value, setValue] = useState('10');
  const [maxRedemptions, setMax] = useState('');
  const [perUser, setPerUser] = useState('1');
  const [expiresAt, setExpires] = useState('');
  const [minRupees, setMin] = useState('0');
  const [planKeys, setPlanKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/admin/coupons', {
        code,
        description,
        type,
        value: type === 'PERCENT' ? Number(value) : Math.round(Number(value) * 100),
        maxRedemptions: maxRedemptions ? Number(maxRedemptions) : null,
        perUserLimit: Number(perUser) || 1,
        validFrom: null,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59+05:30`).toISOString() : null,
        planKeys,
        appliesTo: ['PLAN'],
        minAmountPaise: Math.round(Number(minRupees || 0) * 100),
        isActive: true,
      });
      setCode('');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <form className="space-y-4" onSubmit={(e) => void save(e)}>
        <h2 className="font-semibold">New coupon</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="c-code">Code</Label>
            <Input
              id="c-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              required
              placeholder="DIWALI20"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-type">Discount</Label>
            <Select
              id="c-type"
              value={type}
              onChange={(e) => setType(e.target.value as CouponInput['type'])}
            >
              <option value="PERCENT">Percent</option>
              <option value="FLAT">Flat ₹</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-value">
              {type === 'PERCENT' ? 'Percent (100 = free)' : 'Rupees off'}
            </Label>
            <Input
              id="c-value"
              type="number"
              min={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-expires">Expires (optional)</Label>
            <Input
              id="c-expires"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpires(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-max">Total uses (empty: no limit)</Label>
            <Input
              id="c-max"
              type="number"
              min={1}
              value={maxRedemptions}
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-per-user">Uses per member</Label>
            <Input
              id="c-per-user"
              type="number"
              min={1}
              value={perUser}
              onChange={(e) => setPerUser(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-min">Minimum order ₹ (before GST)</Label>
            <Input
              id="c-min"
              type="number"
              min={0}
              value={minRupees}
              onChange={(e) => setMin(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-description">Description</Label>
            <Input
              id="c-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
            />
          </div>
        </div>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1 text-sm font-medium">Plans (none ticked: every plan)</legend>
          {plans
            .filter((p) => p.pricePaise > 0)
            .map((p) => (
              <label key={p.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={planKeys.includes(p.key)}
                  onChange={(e) =>
                    setPlanKeys(
                      e.target.checked ? [...planKeys, p.key] : planKeys.filter((k) => k !== p.key),
                    )
                  }
                />
                {p.name}
              </label>
            ))}
        </fieldset>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" disabled={busy || code.length < 3}>
          {busy ? 'Saving…' : 'Create coupon'}
        </Button>
      </form>
    </Panel>
  );
}

function Redemptions({ coupon }: { coupon: CouponView }) {
  const rows = useApi(
    () =>
      api.get<{
        items: Array<{
          userId: string;
          orderNumber: string | null;
          discountPaise: number;
          createdAt: string;
        }>;
      }>(`/v1/admin/coupons/${coupon.id}/redemptions`),
    [coupon.id],
  );
  if (!rows.data) return <LoadingList rows={1} />;
  if (rows.data.items.length === 0) return <p className="text-sm text-muted">Not used yet.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {rows.data.items.map((r) => (
        <li key={`${r.orderNumber}-${r.createdAt}`}>
          {new Date(r.createdAt).toLocaleDateString('en-IN')} · order {r.orderNumber} ·{' '}
          {formatRupees(r.discountPaise)} off
        </li>
      ))}
    </ul>
  );
}

function Coupons() {
  const coupons = useApi(() => api.get<{ items: CouponView[] }>('/v1/admin/coupons'), []);
  const plans = useApi(() => api.get<{ items: PlanView[] }>('/v1/admin/plans'), []);
  const [error, setError] = useState<string | null>(null);
  const toggle = async (c: CouponView) => {
    setError(null);
    try {
      await api.patch(`/v1/admin/coupons/${c.id}`, { isActive: !c.isActive });
      await coupons.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <>
      <PageHeader
        title="Coupons"
        description="Percent or flat discounts before GST. A 100% coupon makes the order free."
      />
      <div className="space-y-6">
        {plans.data ? (
          <CreateCoupon plans={plans.data.items} onSaved={() => void coupons.reload()} />
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {coupons.error ? (
          <ErrorState error={coupons.error} onRetry={() => void coupons.reload()} />
        ) : !coupons.data ? (
          <LoadingList rows={2} />
        ) : coupons.data.items.length === 0 ? (
          <EmptyState title="No coupons yet" />
        ) : (
          <ul className="space-y-3">
            {coupons.data.items.map((c) => {
              const expired = hasExpired(c.expiresAt);
              return (
                <li key={c.id}>
                  <Panel className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-mono font-semibold">{c.code}</span> · {describe(c)}
                        {c.description ? (
                          <span className="text-muted"> · {c.description}</span>
                        ) : null}
                      </span>
                      <span className="flex items-center gap-2">
                        {expired ? <Badge>Expired</Badge> : null}
                        <label className="flex items-center gap-2 text-sm">
                          <Switch
                            checked={c.isActive}
                            onCheckedChange={() => void toggle(c)}
                            aria-label={`${c.code} active`}
                          />{' '}
                          Active
                        </label>
                      </span>
                    </div>
                    <p className="text-sm text-muted">
                      Used {c.redemptions}
                      {c.maxRedemptions ? ` of ${c.maxRedemptions}` : ''} times ·{' '}
                      {formatRupees(c.discountGivenPaise)} given · {c.perUserLimit} per member
                      {c.planKeys.length ? ` · ${c.planKeys.join(', ')}` : ' · all plans'}
                      {c.expiresAt
                        ? ` · until ${new Date(c.expiresAt).toLocaleDateString('en-IN')}`
                        : ''}
                    </p>
                    <details>
                      <summary className="cursor-pointer text-sm">Usage report</summary>
                      <div className="mt-2">
                        <Redemptions coupon={c} />
                      </div>
                    </details>
                  </Panel>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

export default function SuperAdminCouponsPage() {
  return (
    <RequirePermission permission="payments.manage">
      <Coupons />
    </RequirePermission>
  );
}

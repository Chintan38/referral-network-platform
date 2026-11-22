'use client';

import {
  PLAN_FEATURES,
  PLAN_INTERVAL_LABELS,
  PLAN_INTERVALS,
  formatRupees,
  type PlanInput,
  type PlanView,
} from '@rnp/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const BLANK: PlanInput = {
  key: '',
  name: '',
  description: '',
  tier: 'pro',
  interval: 'MONTH',
  pricePaise: 0,
  features: [],
  limits: { asksPerMonth: null, myThemes: 1, boostCredits: 0 },
  trialDays: 0,
  isPublic: true,
  isActive: true,
  sortOrder: 50,
};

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

function PlanForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: PlanView | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [plan, setPlan] = useState<PlanInput>(initial ?? BLANK);
  const [rupees, setRupees] = useState(String((initial?.pricePaise ?? 0) / 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PlanInput>) => setPlan((p) => ({ ...p, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...plan, pricePaise: Math.round(Number(rupees || 0) * 100) };
    try {
      if (initial) await api.patch(`/v1/admin/plans/${initial.id}`, body);
      else await api.post('/v1/admin/plans', body);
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
        <h2 className="font-semibold">{initial ? `Edit ${initial.name}` : 'New plan'}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            id="plan-key"
            label="Key"
            hint="Lowercase words joined by hyphens. Cannot change later."
          >
            <Input
              id="plan-key"
              value={plan.key}
              disabled={Boolean(initial)}
              onChange={(e) => set({ key: e.target.value.toLowerCase() })}
              required
            />
          </Field>
          <Field id="plan-name" label="Name">
            <Input
              id="plan-name"
              value={plan.name}
              onChange={(e) => set({ name: e.target.value })}
              required
            />
          </Field>
          <Field
            id="plan-tier"
            label="Tier"
            hint="Plans of one tier share features (monthly and yearly)."
          >
            <Input
              id="plan-tier"
              value={plan.tier}
              onChange={(e) => set({ tier: e.target.value.toLowerCase() })}
              required
            />
          </Field>
          <Field id="plan-interval" label="Billing period">
            <Select
              id="plan-interval"
              value={plan.interval}
              onChange={(e) => set({ interval: e.target.value as PlanInput['interval'] })}
            >
              {PLAN_INTERVALS.map((i) => (
                <option key={i} value={i}>
                  {i === 'NONE' ? 'None (free plan)' : PLAN_INTERVAL_LABELS[i]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="plan-price" label="Price in ₹, excluding GST">
            <Input
              id="plan-price"
              type="number"
              min={0}
              step="0.01"
              value={rupees}
              onChange={(e) => setRupees(e.target.value)}
            />
          </Field>
          <Field id="plan-trial" label="Free trial (days)">
            <Input
              id="plan-trial"
              type="number"
              min={0}
              max={90}
              value={plan.trialDays}
              onChange={(e) => set({ trialDays: Number(e.target.value) || 0 })}
            />
          </Field>
          <Field id="plan-asks" label="Asks per month" hint="Empty for unlimited">
            <Input
              id="plan-asks"
              type="number"
              min={0}
              value={plan.limits.asksPerMonth ?? ''}
              onChange={(e) =>
                set({
                  limits: {
                    ...plan.limits,
                    asksPerMonth: e.target.value === '' ? null : Number(e.target.value),
                  },
                })
              }
            />
          </Field>
          <Field id="plan-themes" label="Saved card themes">
            <Input
              id="plan-themes"
              type="number"
              min={0}
              max={100}
              value={plan.limits.myThemes}
              onChange={(e) =>
                set({ limits: { ...plan.limits, myThemes: Number(e.target.value) || 0 } })
              }
            />
          </Field>
          <Field id="plan-boost" label="Boost credits per period">
            <Input
              id="plan-boost"
              type="number"
              min={0}
              max={1000}
              value={plan.limits.boostCredits}
              onChange={(e) =>
                set({ limits: { ...plan.limits, boostCredits: Number(e.target.value) || 0 } })
              }
            />
          </Field>
        </div>
        <Field id="plan-description" label="Description">
          <Textarea
            id="plan-description"
            value={plan.description}
            maxLength={300}
            onChange={(e) => set({ description: e.target.value })}
            className="min-h-16"
          />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Includes</legend>
          {PLAN_FEATURES.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={plan.features.includes(f.key)}
                onChange={(e) =>
                  set({
                    features: e.target.checked
                      ? [...plan.features, f.key]
                      : plan.features.filter((x) => x !== f.key),
                  })
                }
              />
              {f.label}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={plan.isActive}
              onCheckedChange={(on) => set({ isActive: on })}
              aria-label="On sale"
            />{' '}
            On sale
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={plan.isPublic}
              onCheckedChange={(on) => set({ isPublic: on })}
              aria-label="Shown on the pricing page"
            />{' '}
            Shown on the pricing page
          </label>
          <label className="flex items-center gap-2 text-sm">
            Order
            <Input
              type="number"
              className="h-9 w-20"
              value={plan.sortOrder}
              onChange={(e) => set({ sortOrder: Number(e.target.value) || 0 })}
              aria-label="Order"
            />
          </label>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save plan'}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
        <p className="text-xs text-muted">
          Price changes apply to new orders; orders already placed keep their price.
        </p>
      </form>
    </Panel>
  );
}

function Plans() {
  const plans = useApi(() => api.get<{ items: PlanView[] }>('/v1/admin/plans'), []);
  const [editing, setEditing] = useState<PlanView | 'new' | null>(null);
  return (
    <>
      <PageHeader
        title="Plans and pricing"
        description="Prices exclude GST. Features unlock across the platform; limits are enforced by each module."
        actions={<Button onClick={() => setEditing('new')}>New plan</Button>}
      />
      {editing ? (
        <div className="mb-6">
          <PlanForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              void plans.reload();
            }}
          />
        </div>
      ) : null}
      {plans.error ? (
        <ErrorState error={plans.error} onRetry={() => void plans.reload()} />
      ) : !plans.data ? (
        <LoadingList rows={3} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
          <table className="w-full text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Plan</th>
                <th className="px-3 py-2 font-medium">Price</th>
                <th className="px-3 py-2 font-medium">Limits</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {plans.data.items.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-2">
                    <span className="font-medium">{p.name}</span>
                    <span className="block text-sm text-muted">
                      {p.key} · tier {p.tier}
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {p.pricePaise ? formatRupees(p.pricePaise) : 'Free'}{' '}
                    <span className="text-sm text-muted">{PLAN_INTERVAL_LABELS[p.interval]}</span>
                  </td>
                  <td className="px-3 py-2 text-sm">
                    {p.limits.asksPerMonth ?? '∞'} Asks/month · {p.limits.myThemes} themes ·{' '}
                    {p.limits.boostCredits} boosts
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <Badge tone={p.isActive ? 'success' : 'neutral'}>
                        {p.isActive ? 'On sale' : 'Off sale'}
                      </Badge>
                      {!p.isPublic ? <Badge>Hidden</Badge> : null}
                      {p.trialDays ? <Badge tone="brand">{p.trialDays}-day trial</Badge> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function SuperAdminPlansPage() {
  return (
    <RequirePermission permission="payments.manage">
      <Plans />
    </RequirePermission>
  );
}

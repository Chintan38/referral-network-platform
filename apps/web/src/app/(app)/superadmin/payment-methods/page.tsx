'use client';

import type { PlanView } from '@rnp/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import type { AdminUser, Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';

interface ProviderStatus {
  key: string;
  label: string;
  description: string;
  available: boolean;
}

const HOW: Record<string, string> = {
  free: 'Always on for ₹0 orders (free plans, 100% coupons).',
  manual: 'Switch on and set the instructions and UPI ID under Settings, Payments and plans.',
  razorpay:
    'Switch on and add the key id, key secret and webhook secret under Settings. Set the webhook URL in Razorpay to /v1/public/payments/razorpay/webhook on your domain.',
};

function GrantPlan() {
  const plans = useApi(() => api.get<{ items: PlanView[] }>('/v1/admin/plans'), []);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<AdminUser[]>([]);
  const [userId, setUserId] = useState('');
  const [planKey, setPlanKey] = useState('');
  const [days, setDays] = useState('30');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function find(event: FormEvent) {
    event.preventDefault();
    try {
      setFound(
        (await api.get<Paginated<AdminUser>>('/v1/admin/users', { search, pageSize: 10 })).items,
      );
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    }
  }

  async function grant() {
    setMessage(null);
    try {
      await api.post('/v1/admin/subscriptions/grant', {
        userId,
        planKey,
        days: days ? Number(days) : null,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setMessage({ tone: 'success', text: 'Plan given. The member was told by email.' });
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    }
  }

  return (
    <Panel className="space-y-4">
      <h2 className="font-semibold">Give a member a plan</h2>
      <p className="text-sm text-muted">
        Free of charge, for example for chapter leaders or partners. It replaces their current plan.
      </p>
      <form className="flex gap-2" onSubmit={(e) => void find(e)}>
        <Input
          aria-label="Find a member by name or email"
          placeholder="Name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {found.length > 0 ? (
        <Select aria-label="Member" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Choose a member</option>
          {found.map((u) => (
            <option key={u.id} value={u.id}>
              {u.profile?.fullName ?? 'Member'} · {u.email}
            </option>
          ))}
        </Select>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="g-plan">Plan</Label>
          <Select id="g-plan" value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
            <option value="">Choose a plan</option>
            {(plans.data?.items ?? [])
              .filter((p) => p.pricePaise > 0)
              .map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="g-days">Days (empty: no end)</Label>
          <Input
            id="g-days"
            type="number"
            min={1}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="g-note">Note</Label>
          <Input
            id="g-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </div>
      </div>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Button disabled={!userId || !planKey} onClick={() => void grant()}>
        Give plan
      </Button>
    </Panel>
  );
}

function PaymentMethods() {
  const providers = useApi(
    () => api.get<{ items: ProviderStatus[] }>('/v1/admin/payments/providers'),
    [],
  );
  return (
    <>
      <PageHeader
        title="Payment methods"
        description="Which ways to pay members see at checkout. Instructions, keys and GST details are in Settings."
        actions={
          <Button asChild variant="outline">
            <Link href="/superadmin/settings">Open settings</Link>
          </Button>
        }
      />
      <div className="space-y-6">
        {providers.error ? (
          <ErrorState error={providers.error} onRetry={() => void providers.reload()} />
        ) : !providers.data ? (
          <LoadingList rows={2} />
        ) : (
          <ul className="grid gap-3 md:grid-cols-3">
            {providers.data.items.map((p) => (
              <li key={p.key}>
                <Panel className="h-full space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">{p.label}</h2>
                    <Badge tone={p.available ? 'success' : 'neutral'}>
                      {p.available ? 'On' : 'Off'}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted">{HOW[p.key] ?? p.description}</p>
                </Panel>
              </li>
            ))}
          </ul>
        )}
        <Alert>
          Coupons are switched on or off in Settings too. GST: set the legal name, GSTIN, address
          and state code under Settings, Billing; buyers in the same state pay CGST and SGST, others
          IGST.
        </Alert>
        <GrantPlan />
      </div>
    </>
  );
}

export default function SuperAdminPaymentMethodsPage() {
  return (
    <RequirePermission permission="payments.manage">
      <PaymentMethods />
    </RequirePermission>
  );
}

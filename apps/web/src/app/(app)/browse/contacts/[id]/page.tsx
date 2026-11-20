'use client';

import type { AskView, ListedContactView, PersonProfileView } from '@rnp/shared';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PersonLine } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Avatar } from '@/components/people-bits';
import { ReportButton } from '@/components/report-button';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ApiRequestError, api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** Step 1: connect with the member who knows the person. */
function ConnectStep({ memberId, memberName }: { memberId: string; memberName: string }) {
  const person = useApi(() => api.get<PersonProfileView>(`/v1/people/${memberId}`), [memberId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = person.data?.memberConnection;

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/people/${memberId}/connect`, {});
      await person.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="font-semibold">1. Connect with {memberName}</h2>
      <p className="mt-1 text-sm text-muted">Optional, but it helps {memberName} know you.</p>
      <div className="mt-3">
        {!person.data ? (
          <LoadingList rows={1} />
        ) : person.data.isMe ? (
          <p className="text-[15px] text-muted">This is your own contact.</p>
        ) : state?.status === 'ACCEPTED' ? (
          <Badge tone="success">Connected</Badge>
        ) : state?.status === 'PENDING' ? (
          <Badge tone="warning">
            {state.direction === 'SENT' ? 'Request sent' : `${memberName} asked to connect`}
          </Badge>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => void connect()}>
            <UserPlus aria-hidden="true" /> Send connection request
          </Button>
        )}
      </div>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </Panel>
  );
}

/** Step 2: ask the member for the introduction. */
function RequestStep({ contact }: { contact: ListedContactView }) {
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [sent, setSent] = useState<AskView | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSent(
        await api.post<AskView>(`/v1/browse/contacts/${contact.id}/request`, {
          purpose: purpose.trim(),
        }),
      );
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err
          : new ApiRequestError(0, 'NETWORK_ERROR', errorMessage(err)),
      );
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Alert tone="success">
        <p className="font-semibold">Request sent to {contact.via.name}.</p>
        <p className="mt-1">
          You will be notified when they answer. If they accept, a chat opens between you.
        </p>
        <Button asChild className="mt-3" variant="outline">
          <Link href={`/my-asks/${sent.id}`}>See your request</Link>
        </Button>
      </Alert>
    );
  }

  return (
    <Panel>
      <h2 className="font-semibold">2. Ask {contact.via.name} for the introduction</h2>
      <p className="mt-1 text-sm text-muted">
        {contact.via.name} decides whether to introduce you. Nobody else sees your request.
      </p>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="purpose">Why would you like to meet {contact.name}?</Label>
          <Textarea
            id="purpose"
            minLength={10}
            maxLength={1000}
            value={purpose}
            placeholder="We supply medical shelving and would like to present our range."
            onChange={(event) => setPurpose(event.target.value)}
          />
        </div>
        {error?.code === 'GIVE_TO_GET' ? (
          <Alert tone="info">
            Members who give get: add{' '}
            {Number(error.details?.required ?? 0) - Number(error.details?.current ?? 0)} more
            connections of your own first.{' '}
            <Link className="font-medium underline" href="/connections/new">
              Add a connection
            </Link>
          </Alert>
        ) : error ? (
          <Alert tone="danger">{error.message}</Alert>
        ) : null}
        <Button type="submit" disabled={busy || purpose.trim().length < 10}>
          {busy ? 'Sending…' : 'Request introduction'}
        </Button>
      </form>
    </Panel>
  );
}

/** Reached from "Get connected through [member]" on the Browse page. */
export default function ListedContactPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(
    () => api.get<ListedContactView>(`/v1/browse/contacts/${id}`),
    [id],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={2} />;

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={`Get connected to ${data.name}`}
        description={
          <>
            {data.companyName}
            {data.category ? ` · ${data.category}` : ''}
          </>
        }
      />
      <div className="mb-5 flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <Avatar name={data.via.name} photoUrl={data.via.photoUrl} />
        <p className="text-[15px]">
          <PersonLine person={data.via} /> knows {data.name}.
        </p>
        <ReportButton
          targetType="BROWSE_LISTING"
          targetId={data.id}
          what="this listing"
          className="ml-auto"
        />
      </div>
      <div className="space-y-4">
        <ConnectStep memberId={data.via.userId} memberName={data.via.name} />
        <RequestStep contact={data} />
      </div>
    </div>
  );
}

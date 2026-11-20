'use client';

import {
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from '@rnp/shared';
import { Flag, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useState, type FormEvent } from 'react';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

/** "Report" link that opens a short form; moderators review reports in the admin area. */
export function ReportButton({
  targetType,
  targetId,
  what,
  className,
}: {
  targetType: ReportTargetType;
  targetId: string;
  /** What is reported, for the dialog title, for example "this ask". */
  what: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('SPAM');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/reports', {
        targetType,
        targetId,
        reason,
        details: details.trim() || undefined,
      });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" className={className}>
          <Flag aria-hidden="true" /> Report
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-panel)] bg-surface p-5 shadow-xl">
          <div className="mb-3 flex items-start justify-between gap-3">
            <Dialog.Title className="text-lg font-semibold">Report {what}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mb-4 text-sm text-muted">
            A moderator reviews every report. The member is not told who reported them.
          </Dialog.Description>
          {sent ? (
            <Alert tone="success">Thank you. We will review it and let you know.</Alert>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">What is wrong?</legend>
                {REPORT_REASONS.map((r) => (
                  <label key={r} className="flex items-center gap-2 text-[15px]">
                    <input
                      type="radio"
                      name="report-reason"
                      checked={reason === r}
                      onChange={() => setReason(r)}
                    />
                    {REPORT_REASON_LABELS[r]}
                  </label>
                ))}
              </fieldset>
              <div className="space-y-1.5">
                <Label htmlFor={`report-details-${targetId}`}>Details (optional)</Label>
                <Textarea
                  id={`report-details-${targetId}`}
                  maxLength={1000}
                  value={details}
                  onChange={(event) => setDetails(event.target.value)}
                />
              </div>
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Button type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send report'}
              </Button>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

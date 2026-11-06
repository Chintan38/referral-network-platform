'use client';

import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/use-api';

function PreferenceSwitch({
  id,
  label,
  help,
  checked,
  field,
}: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  field: 'emailNotifications' | 'leaderboardOptOut';
}) {
  const { reload } = useAuth();
  const [value, setValue] = useState(checked);
  const [error, setError] = useState<string | null>(null);

  async function change(next: boolean) {
    setValue(next);
    setError(null);
    try {
      await api.patch('/v1/me/profile', { [field]: field === 'leaderboardOptOut' ? !next : next });
      await reload();
    } catch (err) {
      setValue(!next);
      setError(errorMessage(err));
    }
  }

  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-help`} className="mt-1 text-sm text-muted">
          {help}
        </p>
        {error ? <p className="mt-1 text-sm text-danger">{error}</p> : null}
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-help`}
        checked={value}
        onCheckedChange={(next) => void change(next)}
      />
    </div>
  );
}

export default function PrivacyPage() {
  const router = useRouter();
  const { me, signOut } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [erasing, setErasing] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);

  async function download() {
    setExporting(true);
    setExportError(null);
    try {
      const data = await api.get<unknown>('/v1/me/data-export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `my-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  async function erase(event: FormEvent) {
    event.preventDefault();
    setErasing(true);
    setEraseError(null);
    try {
      await api.post('/v1/me/erase', { confirmEmail });
      await signOut().catch(() => undefined);
      router.replace('/');
    } catch (err) {
      setEraseError(errorMessage(err));
      setErasing(false);
    }
  }

  if (!me) return null;
  const profile = me.profile;

  return (
    <>
      <PageHeader
        title="Privacy and data"
        description="What others can see, what we send you, and your rights under the DPDP Act."
      />
      <div className="max-w-2xl space-y-6">
        <Panel>
          <h2 className="font-semibold">What stays private</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px]">
            <li>
              Your connections, and any contact names or phone numbers you add, are never shown to
              anyone.
            </li>
            <li>Askers see who you are only after you accept their request.</li>
            <li>Guests see only how many members can help, never who.</li>
            <li>Your email address and phone number are not shown to other members.</li>
          </ul>
        </Panel>

        <Panel className="divide-y divide-line py-2 sm:py-2">
          <PreferenceSwitch
            id="email-notifications"
            label="Email notifications"
            help="Introduction requests and accepted asks by email. Sign-in codes are always sent."
            checked={profile?.emailNotifications ?? true}
            field="emailNotifications"
          />
          <PreferenceSwitch
            id="leaderboard"
            label="Show me on leaderboards"
            help="The public Top 10 lists members by introductions made."
            checked={!(profile?.leaderboardOptOut ?? false)}
            field="leaderboardOptOut"
          />
        </Panel>

        <Panel>
          <h2 className="font-semibold">Download your data</h2>
          <p className="mt-1 text-[15px] text-muted">
            A JSON file with your account, profile, connections, asks, introductions and messages.
            Stored contact details of your connections are encrypted and are not included.
          </p>
          {exportError ? (
            <Alert tone="danger" className="mt-3">
              {exportError}
            </Alert>
          ) : null}
          <Button
            variant="outline"
            className="mt-4"
            disabled={exporting}
            onClick={() => void download()}
          >
            <Download aria-hidden="true" /> {exporting ? 'Preparing…' : 'Download my data'}
          </Button>
        </Panel>

        <Panel className="border-danger/40">
          <h2 className="font-semibold text-danger">Delete my data</h2>
          <p className="mt-1 text-[15px]">
            Your profile, connections, asks and messages are erased and your account is closed.
            Members you chatted with will see “Former member”. This cannot be undone. Records we
            must keep by law (the audit log) are retained.
          </p>
          <form onSubmit={erase} className="mt-4 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="confirm-email">Type your email address to confirm</Label>
              <Input
                id="confirm-email"
                type="email"
                autoComplete="off"
                value={confirmEmail}
                onChange={(event) => setConfirmEmail(event.target.value)}
                placeholder={me.email}
              />
            </div>
            {eraseError ? <Alert tone="danger">{eraseError}</Alert> : null}
            <Button
              type="submit"
              variant="destructive"
              disabled={erasing || confirmEmail.trim().toLowerCase() !== me.email}
            >
              {erasing ? 'Deleting…' : 'Delete my data and close my account'}
            </Button>
          </form>
        </Panel>
      </div>
    </>
  );
}

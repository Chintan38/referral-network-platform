'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/use-api';

const LOCALES = [
  ['en', 'English'],
  ['hi', 'हिन्दी (Hindi)'],
  ['gu', 'ગુજરાતી (Gujarati)'],
  ['mr', 'मराठी (Marathi)'],
  ['ta', 'தமிழ் (Tamil)'],
  ['te', 'తెలుగు (Telugu)'],
  ['kn', 'ಕನ್ನಡ (Kannada)'],
  ['bn', 'বাংলা (Bengali)'],
] as const;

function ProfileForm() {
  const { me, reload } = useAuth();
  const welcome = useSearchParams().get('welcome') === '1';
  const [fullName, setFullName] = useState(me?.profile?.fullName ?? '');
  const [locale, setLocale] = useState(me?.profile?.locale ?? 'en');
  const [timezone, setTimezone] = useState(me?.profile?.timezone ?? 'Asia/Kolkata');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await api.patch('/v1/me/profile', { fullName, locale, timezone });
      await reload();
      setMessage({ tone: 'success', text: 'Profile saved.' });
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title={welcome ? 'Welcome. Tell members who you are.' : 'Profile'}
        description="Members see your name on your asks and introductions."
      />
      <form onSubmit={onSubmit} className="max-w-lg space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" value={me?.email ?? ''} disabled readOnly />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
          <Input
            id="fullName"
            required
            minLength={2}
            maxLength={120}
            autoComplete="name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="locale">Language</Label>
            <Select id="locale" value={locale} onChange={(event) => setLocale(event.target.value)}>
              {LOCALES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="timezone">Time zone</Label>
            <Input
              id="timezone"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
          </div>
        </div>
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save profile'}
        </Button>
      </form>
    </>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfileForm />
    </Suspense>
  );
}

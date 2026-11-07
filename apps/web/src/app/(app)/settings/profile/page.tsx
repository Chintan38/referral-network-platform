'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { CitySelect } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import {
  CategoriesSection,
  MembershipsSection,
  MyCompaniesSection,
  PhotoSection,
  SocialLinksSection,
} from '@/components/profile-sections';
import { Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/lookups';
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
  const { lookups } = useLookups();
  const params = useSearchParams();
  const welcome = params.get('welcome') === '1';
  // Where a new member was going before signing up (for example a Browse introduction).
  const nextParam = params.get('next');
  const next = nextParam?.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;
  const profile = me?.profile;
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [designation, setDesignation] = useState(profile?.designation ?? '');
  const [cityId, setCityId] = useState(profile?.cityId ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [languages, setLanguages] = useState((profile?.languages ?? []).join(', '));
  const [locale, setLocale] = useState(profile?.locale ?? 'en');
  const [timezone, setTimezone] = useState(profile?.timezone ?? 'Asia/Kolkata');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await api.patch('/v1/me/profile', {
        fullName,
        designation,
        cityId: cityId || null,
        phone: phone.trim() || null,
        bio,
        languages: languages
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean),
        locale,
        timezone,
      });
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
        description="Members see your name, role and company on your asks and introductions."
        actions={
          <Button asChild variant="outline">
            <Link href="/people/me">View my profile</Link>
          </Button>
        }
      />
      <div className="max-w-3xl space-y-6">
        <PhotoSection />
        <Panel>
          <form onSubmit={onSubmit} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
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
              <div className="space-y-2">
                <Label htmlFor="designation">Designation</Label>
                <Input
                  id="designation"
                  maxLength={120}
                  autoComplete="organization-title"
                  placeholder="Managing Director"
                  value={designation}
                  onChange={(event) => setDesignation(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" value={me?.email ?? ''} disabled readOnly />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone (optional)</Label>
                <Input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+91 98000 00000"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  aria-describedby="phone-help"
                />
                <p id="phone-help" className="text-sm text-muted">
                  Not used to sign in. Not shown to other members in this version.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <CitySelect
                  id="city"
                  lookups={lookups}
                  value={cityId}
                  onChange={(event) => setCityId(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="languages">Languages you speak</Label>
                <Input
                  id="languages"
                  placeholder="English, Gujarati, Hindi"
                  value={languages}
                  onChange={(event) => setLanguages(event.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bio">About you</Label>
              <Textarea
                id="bio"
                maxLength={1000}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
                placeholder="What your business does and who you work with."
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="locale">Language of the app</Label>
                <Select
                  id="locale"
                  value={locale}
                  onChange={(event) => setLocale(event.target.value)}
                >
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
            {next && message?.tone === 'success' ? (
              <Button asChild>
                <Link href={next}>Continue where you left off</Link>
              </Button>
            ) : null}
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </Button>
          </form>
        </Panel>
        <MyCompaniesSection />
        <CategoriesSection />
        <MembershipsSection />
        <SocialLinksSection />
      </div>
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

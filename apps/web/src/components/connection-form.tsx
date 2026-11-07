'use client';

import type { ConnectionView, LookupItem } from '@rnp/shared';
import { Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CompanyPicker } from './company-picker';
import { CategorySelect, CitySelect, DepartmentSelect, LevelSelect } from './network-bits';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { errorMessage } from '@/lib/use-api';

const STRENGTHS = [
  { value: 1, label: 'Met once' },
  { value: 2, label: 'Acquaintance' },
  { value: 3, label: 'We talk sometimes' },
  { value: 4, label: 'Good working relationship' },
  { value: 5, label: 'Close: they take my calls' },
];

/**
 * Add or edit a connection (a Give). The person's name is shown back to the owner only; the
 * phone is write-only. Askers never see who you know.
 */
export function ConnectionForm({
  existing,
  onSaved,
}: {
  existing?: ConnectionView;
  onSaved: (connection: ConnectionView) => void;
}) {
  const { lookups } = useLookups();
  const [contactName, setContactName] = useState(existing?.contactName ?? '');
  const [designation, setDesignation] = useState(existing?.designation ?? '');
  const [company, setCompany] = useState<LookupItem | null>(existing?.company ?? null);
  const [categoryId, setCategoryId] = useState(existing?.category?.id ?? '');
  const [cityId, setCityId] = useState(existing?.city?.id ?? '');
  const [branch, setBranch] = useState(existing?.branch ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [departmentId, setDepartmentId] = useState(existing?.department?.id ?? '');
  const [levelId, setLevelId] = useState(existing?.seniorityLevel?.id ?? '');
  const [strength, setStrength] = useState(existing?.relationshipStrength ?? 3);
  const [yearsKnown, setYearsKnown] = useState(existing?.yearsKnown?.toString() ?? '');
  const [matching, setMatching] = useState((existing?.visibility ?? 'MATCHING') === 'MATCHING');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [contactPhone, setContactPhone] = useState('');
  const [removePhone, setRemovePhone] = useState(false);
  const [consent, setConsent] = useState(false);
  const [listed, setListed] = useState(existing?.listedInBrowse ?? false);
  const [listingConsent, setListingConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = contactName.trim();
  const nameChanged = name !== (existing?.contactName ?? '');
  const addsContact = (nameChanged && name !== '') || contactPhone.trim() !== '';
  // A new listing (or one that would start again) needs the person's consent.
  const newListing = listed && !existing?.listedInBrowse;
  const canList = name !== '' && matching;
  const ready =
    company && (!addsContact || consent) && (!newListing || (canList && listingConsent));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    // On create, empty fields are left out; on edit, null clears them.
    const text = (value: string) => value.trim() || (existing ? null : undefined);
    const id = (value: string) => value || (existing ? null : undefined);
    const body: Record<string, unknown> = {
      companyId: company!.id,
      designation: text(designation),
      categoryId: id(categoryId),
      cityId: id(cityId),
      branch: text(branch),
      address: text(address),
      departmentId: id(departmentId),
      seniorityLevelId: id(levelId),
      relationshipStrength: strength,
      yearsKnown: yearsKnown === '' ? (existing ? null : undefined) : Number(yearsKnown),
      visibility: matching ? 'MATCHING' : 'PRIVATE',
      notes: text(notes),
    };
    if (nameChanged) body.contactName = name || null;
    if (contactPhone.trim()) body.contactPhone = contactPhone.trim();
    else if (existing && removePhone) body.contactPhone = null;
    if (addsContact) body.contactConsent = true;
    if (listed !== (existing?.listedInBrowse ?? false)) body.listInBrowse = listed;
    if (newListing) body.listingConsent = true;
    try {
      const saved = existing
        ? await api.patch<ConnectionView>(`/v1/connections/${existing.id}`, body)
        : await api.post<ConnectionView>('/v1/connections', body);
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-6">
      <fieldset className="space-y-4">
        <legend className="mb-1 font-semibold">Who do you know?</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="contact-name">Person&apos;s name</Label>
            <Input
              id="contact-name"
              autoComplete="off"
              maxLength={120}
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              aria-describedby="contact-name-help"
            />
            <p id="contact-name-help" className="text-sm text-muted">
              <Lock className="mr-1 inline size-3.5" aria-hidden="true" />
              Only you see the name. It is stored encrypted.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="designation">Designation</Label>
            <Input
              id="designation"
              maxLength={120}
              placeholder="Purchase Manager"
              value={designation}
              onChange={(event) => setDesignation(event.target.value)}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="company">Company name</Label>
          <CompanyPicker id="company" value={company} onChange={setCompany} allowCreate />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="category">Company category</Label>
            <CategorySelect
              id="category"
              lookups={lookups}
              anyLabel="Choose a category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              aria-describedby="category-help"
            />
            <p id="category-help" className="text-sm text-muted">
              For example Pharmacy, School or Hospital. Asks for this category reach you.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="city">Company location</Label>
            <CitySelect
              id="city"
              lookups={lookups}
              anyLabel="Choose a city"
              value={cityId}
              onChange={(event) => setCityId(event.target.value)}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="branch">Plant or branch where they work</Label>
            <Input
              id="branch"
              maxLength={120}
              placeholder="Hazira plant"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="address">Complete company address</Label>
            <Textarea
              id="address"
              maxLength={500}
              rows={2}
              placeholder="Plot 12, GIDC Makarpura, Vadodara 390010"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="department">Department (optional)</Label>
            <DepartmentSelect
              id="department"
              lookups={lookups}
              anyLabel="Not specified"
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="level">Their level (optional)</Label>
            <LevelSelect
              id="level"
              lookups={lookups}
              anyLabel="Not specified"
              value={levelId}
              onChange={(event) => setLevelId(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="strength">How well do you know them?</Label>
            <Select
              id="strength"
              value={strength}
              onChange={(event) => setStrength(Number(event.target.value))}
            >
              {STRENGTHS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="years">Years known (optional)</Label>
            <Input
              id="years"
              type="number"
              inputMode="numeric"
              min={0}
              max={80}
              value={yearsKnown}
              onChange={(event) => setYearsKnown(event.target.value)}
            />
          </div>
        </div>
        <div className="flex items-start justify-between gap-4 rounded-[var(--radius-control)] border border-line p-3">
          <div>
            <Label htmlFor="matching">Use this connection to answer asks</Label>
            <p id="matching-help" className="mt-1 text-sm text-muted">
              When on, you are asked to help with matching asks and earn points for each
              introduction. You always decide; nothing is shared until you accept.
            </p>
          </div>
          <Switch
            id="matching"
            aria-describedby="matching-help"
            checked={matching}
            onCheckedChange={setMatching}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="notes">Private notes (optional)</Label>
          <Textarea
            id="notes"
            maxLength={1000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Only you can see these notes"
          />
        </div>
      </fieldset>

      <fieldset className="space-y-4 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <legend className="flex items-center gap-2 px-1 font-semibold">
          <Lock className="size-4" aria-hidden="true" /> Phone number (optional)
        </legend>
        <p className="text-sm text-muted">
          Stored encrypted for your own records and never shown again: not to askers, not to admins,
          and not to you.
        </p>
        {existing?.hasContactPhone ? (
          <Alert tone="info">
            A phone number is stored. Type a new one to replace it.
            <label className="mt-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={removePhone}
                onChange={(event) => setRemovePhone(event.target.checked)}
              />
              Remove the stored phone number
            </label>
          </Alert>
        ) : null}
        <div className="space-y-2 sm:max-w-xs">
          <Label htmlFor="contact-phone">Phone</Label>
          <Input
            id="contact-phone"
            type="tel"
            autoComplete="off"
            inputMode="tel"
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
          />
        </div>
      </fieldset>

      {addsContact ? (
        <label className="flex items-start gap-2 text-[15px]">
          <input
            type="checkbox"
            className="mt-1"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          This person agreed to me storing their name and phone number here.
        </label>
      ) : null}

      <fieldset className="space-y-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <legend className="px-1 font-semibold">Browse listing (optional)</legend>
        <p className="text-sm text-muted">
          Listed people appear on the public Browse page with their name, company and category, and
          visitors can ask you to introduce them. Their phone, notes and other details stay private.
          You always decide whether to make an introduction.
        </p>
        <label className="flex items-start gap-2 text-[15px]">
          <input
            type="checkbox"
            className="mt-1"
            checked={listed}
            disabled={!canList && !listed}
            onChange={(event) => setListed(event.target.checked)}
          />
          List {name || 'this person'} in Browse
        </label>
        {!canList ? (
          <p className="text-sm text-muted">
            Add the person&apos;s name and keep &quot;Use this connection to answer asks&quot; on to
            list them.
          </p>
        ) : null}
        {newListing ? (
          <label className="flex items-start gap-2 text-[15px]">
            <input
              type="checkbox"
              className="mt-1"
              checked={listingConsent}
              onChange={(event) => setListingConsent(event.target.checked)}
            />
            {name || 'This person'} agreed to be listed publicly with their name, company and
            category.
          </label>
        ) : null}
      </fieldset>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" size="lg" disabled={!ready || busy}>
        {busy ? 'Saving…' : existing ? 'Save changes' : 'Add connection'}
      </Button>
    </form>
  );
}

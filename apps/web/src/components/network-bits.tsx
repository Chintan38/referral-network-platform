import type { AskStatus, MasterLookups, MatchStatus, PersonSummary } from '@rnp/shared';
import Link from 'next/link';
import type { ComponentProps } from 'react';
import { Badge } from './ui/badge';
import { Select } from './ui/select';
import { ASK_STATUS, MATCH_STATUS } from '@/lib/network';

export function AskStatusBadge({ status }: { status: AskStatus }) {
  const s = ASK_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function MatchStatusBadge({ status }: { status: MatchStatus }) {
  const s = MATCH_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** "Asha Mehta · Purchase Manager, Mehta Exports · Vadodara" */
export function PersonLine({ person, link = true }: { person: PersonSummary; link?: boolean }) {
  const details = [person.designation, person.companyName].filter(Boolean).join(', ');
  return (
    <span>
      {link ? (
        <Link
          className="font-medium underline-offset-4 hover:underline"
          href={`/people/${person.userId}`}
        >
          {person.name}
        </Link>
      ) : (
        <span className="font-medium">{person.name}</span>
      )}
      {details ? <span className="text-muted"> · {details}</span> : null}
      {person.cityName ? <span className="text-muted"> · {person.cityName}</span> : null}
    </span>
  );
}

type SelectProps = Omit<ComponentProps<'select'>, 'children'> & { lookups: MasterLookups | null };

export function DepartmentSelect({
  lookups,
  anyLabel,
  ...props
}: SelectProps & { anyLabel?: string }) {
  return (
    <Select {...props} disabled={!lookups || props.disabled}>
      <option value="">{anyLabel ?? 'Choose a department'}</option>
      {lookups?.departments.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </Select>
  );
}

export function LevelSelect({ lookups, anyLabel, ...props }: SelectProps & { anyLabel?: string }) {
  return (
    <Select {...props} disabled={!lookups || props.disabled}>
      <option value="">{anyLabel ?? 'Choose a level'}</option>
      {lookups?.seniorityLevels.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </Select>
  );
}

export function CategorySelect({
  lookups,
  anyLabel,
  ...props
}: SelectProps & { anyLabel?: string }) {
  return (
    <Select {...props} disabled={!lookups || props.disabled}>
      <option value="">{anyLabel ?? 'Choose a category'}</option>
      {lookups?.businessCategories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}

export function CitySelect({ lookups, anyLabel, ...props }: SelectProps & { anyLabel?: string }) {
  return (
    <Select {...props} disabled={!lookups || props.disabled}>
      <option value="">{anyLabel ?? 'No city'}</option>
      {lookups?.cities.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}, {c.state}
        </option>
      ))}
    </Select>
  );
}

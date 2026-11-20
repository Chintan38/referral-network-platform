'use client';

import {
  IMAGE_MAX_BYTES,
  IMAGE_TYPES,
  URGENCIES,
  URGENCY_LABELS,
  type GroupBadge,
  type MemberCard,
  type Urgency,
} from '@rnp/shared';
import { BadgeCheck, ImageUp, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { LevelBadge } from './points-bits';
import { initials, urgencyText, urgencyTone } from '@/lib/network';
import { errorMessage } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const AVATAR_SIZES = {
  sm: 'size-9 text-sm',
  md: 'size-12 text-base',
  lg: 'size-20 text-2xl',
} as const;

/** A member's photo, or their initials when there is none. */
export function Avatar({
  name,
  photoUrl,
  size = 'md',
  className,
}: {
  name: string;
  photoUrl: string | null;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
}) {
  const classes = cn('shrink-0 rounded-full object-cover', AVATAR_SIZES[size], className);
  if (photoUrl) {
    // Uploaded images are served by the API; next/image would need a loader for them.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt="" className={cn(classes, 'border border-line bg-surface')} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        classes,
        'flex items-center justify-center bg-brand font-semibold text-brand-ink',
      )}
    >
      {initials(name) || '?'}
    </span>
  );
}

/** A square logo, or a placeholder letter. */
export function Logo({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null;
  className?: string;
}) {
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={`${name} logo`}
        className={cn(
          'size-10 shrink-0 rounded-[var(--radius-control)] border border-line bg-white object-contain',
          className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-line bg-accent font-semibold text-muted',
        className,
      )}
    >
      {name.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

/** Checks an image before upload so members get a clear message without a round trip. */
export function imageProblem(file: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return 'Choose a JPEG, PNG or WebP image.';
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return `The image must be ${IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller.`;
  }
  return null;
}

/** "Upload photo" / "Change" and "Remove" buttons with a hidden file input. */
export function ImageUploadButtons({
  label,
  hasImage,
  onUpload,
  onRemove,
  size = 'sm',
}: {
  /** What is uploaded, for example "photo" or "logo". */
  label: string;
  hasImage: boolean;
  onUpload: (file: File) => Promise<unknown>;
  onRemove?: () => Promise<unknown>;
  size?: 'sm' | 'default';
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onChange(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    await run(() => onUpload(file));
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          id={inputId}
          type="file"
          accept={IMAGE_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => void onChange(event.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          size={size}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <ImageUp aria-hidden="true" />
          {busy ? 'Uploading…' : hasImage ? `Change ${label}` : `Upload ${label}`}
        </Button>
        {hasImage && onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size={size}
            disabled={busy}
            onClick={() => void run(onRemove)}
          >
            <Trash2 aria-hidden="true" /> Remove
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : (
        <p className="mt-1.5 text-sm text-muted">JPEG, PNG or WebP, up to 2 MB.</p>
      )}
    </div>
  );
}

/** Group badges. Verified badges show the group logo. */
export function GroupBadges({ badges, empty }: { badges: GroupBadge[]; empty?: ReactNode }) {
  if (badges.length === 0) return empty ? <>{empty}</> : null;
  return (
    <ul className="flex flex-wrap gap-2">
      {badges.map((badge) => (
        <li
          key={`${badge.groupId}-${badge.chapterName ?? ''}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface py-1 pl-1.5 pr-3 text-sm"
        >
          {badge.verified && badge.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={badge.logoUrl} alt="" className="size-5 rounded-full object-contain" />
          ) : null}
          {badge.verified ? (
            <BadgeCheck className="size-4 text-success" aria-label="Verified" />
          ) : null}
          <span className="font-medium">{badge.groupName}</span>
          {badge.chapterName ? (
            <span className="text-muted">
              {badge.chapterName}
              {badge.cityName ? `, ${badge.cityName}` : ''}
            </span>
          ) : null}
          {!badge.verified ? <span className="text-muted">(not verified yet)</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  return <Badge tone={urgencyTone(urgency)}>{urgencyText(urgency)}</Badge>;
}

/** Urgency 1 to 5 as a row of large buttons with the meaning spelled out. */
export function UrgencyPicker({
  value,
  onChange,
}: {
  value: Urgency;
  onChange: (urgency: Urgency) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">How urgent is it?</legend>
      <div className="mt-2 grid grid-cols-5 gap-1.5" role="radiogroup">
        {URGENCIES.map((level) => (
          <label
            key={level}
            className={cn(
              'flex cursor-pointer flex-col items-center rounded-[var(--radius-control)] border px-1 py-2 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand',
              value === level
                ? 'border-brand bg-brand/10 text-brand'
                : 'border-line hover:bg-accent',
            )}
          >
            <input
              type="radio"
              name="urgency"
              className="sr-only"
              checked={value === level}
              onChange={() => onChange(level)}
            />
            <span className="text-lg font-semibold">{level}</span>
            <span className="text-xs leading-tight">{URGENCY_LABELS[level]}</span>
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-sm text-muted">1 = whenever possible, 5 = very urgent.</p>
    </fieldset>
  );
}

/** A member in search results and suggestions. */
export function MemberCardView({ member, action }: { member: MemberCard; action?: ReactNode }) {
  const details = [member.designation, member.companyName].filter(Boolean).join(', ');
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
      <Avatar name={member.name} photoUrl={member.photoUrl} />
      <div className="min-w-0 flex-1">
        <Link
          href={`/people/${member.userId}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {member.name}
        </Link>
        {details || member.cityName ? (
          <p className="text-sm text-muted">
            {details}
            {details && member.cityName ? ' · ' : ''}
            {member.cityName}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {member.verified ? <Badge tone="success">Verified</Badge> : null}
          <LevelBadge level={member.level} />
          <Badge tone="brand">{member.points} points</Badge>
          {member.categories.map((c) => (
            <Badge key={c.id}>{c.name}</Badge>
          ))}
          {member.badges.map((b) => (
            <Badge key={`${b.groupId}-${b.chapterName ?? ''}`} tone="success">
              {b.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={b.logoUrl} alt="" className="mr-1 size-3.5 rounded-full object-contain" />
              ) : (
                <BadgeCheck className="mr-1 size-3" aria-hidden="true" />
              )}
              {b.groupName}
            </Badge>
          ))}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

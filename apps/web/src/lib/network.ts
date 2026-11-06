import {
  URGENCY_LABELS,
  type AskStatus,
  type MatchStatus,
  type TargetView,
  type Urgency,
} from '@rnp/shared';

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

/**
 * "Purchase and Procurement, Manager or above, at L&T"
 * "Pharmacies, Vadodara" (an ask for a business category in a city)
 */
export function describeTarget(target: TargetView): string {
  const parts: string[] = [];
  if (target.department) parts.push(target.department.name);
  if (target.seniorityLevel) parts.push(`${target.seniorityLevel.name} or above`);
  if (target.company) {
    parts.push(`at ${target.company.name}${target.category ? ` (${target.category.name})` : ''}`);
  } else if (target.category) {
    parts.push(parts.length > 0 ? `in ${target.category.name}` : target.category.name);
  }
  if (target.city) parts.push(target.city.name);
  return parts.join(', ');
}

export const ASK_STATUS: Record<AskStatus, { label: string; tone: Tone }> = {
  OPEN: { label: 'Looking for matches', tone: 'brand' },
  MATCHED: { label: 'Members asked', tone: 'success' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'warning' },
};

export const MATCH_STATUS: Record<MatchStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for you', tone: 'warning' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
};

export const URGENCY_LABEL = URGENCY_LABELS;

/** "Urgency 4 of 5 · High" */
export function urgencyText(urgency: Urgency): string {
  return `Urgency ${urgency} of 5 · ${URGENCY_LABELS[urgency]}`;
}

export function urgencyTone(urgency: Urgency): Tone {
  if (urgency >= 5) return 'danger';
  if (urgency === 4) return 'warning';
  if (urgency <= 2) return 'neutral';
  return 'brand';
}

/** "Asha Mehta" -> "AM", for avatars without a photo. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatRupees(value: number): string {
  return rupees.format(value);
}

const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatDate(value: string | Date): string {
  return day.format(new Date(value));
}

/** "in 3 days", "today", or "3 days ago". */
export function daysFromNow(value: string | Date, now: Date = new Date()): string {
  const days = Math.round((new Date(value).getTime() - now.getTime()) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  if (days === -1) return 'yesterday';
  return `${-days} days ago`;
}

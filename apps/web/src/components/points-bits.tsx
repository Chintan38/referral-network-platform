import {
  ACHIEVEMENT_INFO,
  LEVEL_LABELS,
  type Achievement,
  type Level,
  type TestimonialView,
} from '@rnp/shared';
import { Award, Star } from 'lucide-react';
import { PersonLine } from './network-bits';
import { cn } from '@/lib/utils';
import { formatDate, formatRupees } from '@/lib/network';

const LEVEL_STYLE: Record<Level, string> = {
  BRONZE: 'bg-[#cd7f32]/15 text-[#8a5523]',
  SILVER: 'bg-[#9ca3af]/20 text-[#4b5563]',
  GOLD: 'bg-marigold/25 text-[#7a5a00]',
  PLATINUM: 'bg-[#6d8fa8]/20 text-[#33536b]',
};

/** "Gold" badge in the level's colour. */
export function LevelBadge({ level, className }: { level: Level; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold',
        LEVEL_STYLE[level],
        className,
      )}
    >
      <Award className="size-3" aria-hidden="true" />
      {LEVEL_LABELS[level]}
    </span>
  );
}

export function AchievementBadges({ achievements }: { achievements: Achievement[] }) {
  if (achievements.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Achievements">
      {achievements.map((a) => (
        <li
          key={a}
          title={ACHIEVEMENT_INFO[a].description}
          className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium"
        >
          {ACHIEVEMENT_INFO[a].label}
        </li>
      ))}
    </ul>
  );
}

/** Five stars, the first `rating` filled. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span className={cn('inline-flex', className)} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={cn('size-4', n <= rating ? 'fill-marigold text-marigold' : 'text-line')}
        />
      ))}
    </span>
  );
}

/** One testimonial: stars, text, who wrote it and (when given) the deal value. */
export function TestimonialCard({
  testimonial,
  show = 'author',
}: {
  testimonial: TestimonialView;
  /** Whose name to show: the author (on a profile) or the subject (testimonials I wrote). */
  show?: 'author' | 'subject';
}) {
  return (
    <figure className="rounded-[var(--radius-panel)] border border-line bg-surface p-4">
      <Stars rating={testimonial.rating} />
      <blockquote className="mt-2 whitespace-pre-line text-[15px]">“{testimonial.text}”</blockquote>
      <figcaption className="mt-2 text-sm text-muted">
        {show === 'author' ? 'From ' : 'About '}
        <PersonLine person={show === 'author' ? testimonial.author : testimonial.subject} />
        {testimonial.dealValue !== null ? ` · Deal ${formatRupees(testimonial.dealValue)}` : ''}
        {' · '}
        {formatDate(testimonial.approvedAt ?? testimonial.createdAt)}
      </figcaption>
    </figure>
  );
}

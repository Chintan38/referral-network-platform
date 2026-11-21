'use client';

import { useId, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '@/lib/utils';

/** Categorical slots in fixed order: a series keeps its colour whatever else is shown. */
export const SERIES = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
] as const;

const AXIS = { stroke: 'var(--chart-axis)', fontSize: 12, tick: { fill: 'var(--muted)' } };

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-IN').format(value);
}

/** "2026-11-05" -> "5 Nov" */
export function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function percent(value: number | null, digits = 0): string {
  return value === null ? '—' : `${(value * 100).toFixed(digits)}%`;
}

function TooltipBox({
  active,
  label,
  payload,
  labelFormat,
}: {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ name?: string | number; value?: number | string; color?: string }>;
  labelFormat?: (label: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-md">
      {label !== undefined ? (
        <p className="mb-1 font-medium">{labelFormat ? labelFormat(String(label)) : label}</p>
      ) : null}
      {payload.map((p) => (
        <p key={String(p.name)} className="flex items-center gap-2">
          <span
            className="size-2.5 rounded-sm"
            style={{ background: p.color }}
            aria-hidden="true"
          />
          <span className="text-muted">{p.name}</span>
          <span className="ml-auto font-medium tabular-nums">
            {typeof p.value === 'number' ? formatNumber(p.value) : p.value}
          </span>
        </p>
      ))}
    </div>
  );
}

export interface TableData {
  columns: string[];
  rows: Array<Array<string | number>>;
}

/**
 * A titled chart with a legend and a "Show table" switch: identity never depends on colour
 * alone, and every chart's numbers can be read as a table.
 */
export function ChartCard({
  title,
  description,
  legend,
  table,
  children,
  className,
  action,
}: {
  title: string;
  description?: ReactNode;
  legend?: Array<{ label: string; color: string; dashed?: boolean }>;
  table?: TableData;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <section
      aria-labelledby={`${id}-title`}
      data-print-avoid-break
      className={cn('rounded-[var(--radius-panel)] border border-line bg-surface p-4', className)}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`${id}-title`} className="font-semibold">
            {title}
          </h3>
          {description ? <p className="text-sm text-muted">{description}</p> : null}
        </div>
        <div className="flex items-center gap-2" data-print-hide>
          {action}
          {table ? (
            <button
              type="button"
              className="text-sm text-muted underline-offset-2 hover:underline"
              aria-pressed={showTable}
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? 'Show chart' : 'Show table'}
            </button>
          ) : null}
        </div>
      </div>
      {legend && legend.length > 1 ? (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legend">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4"
                style={{
                  background: l.dashed ? 'transparent' : l.color,
                  borderTop: l.dashed ? `2px dashed ${l.color}` : undefined,
                }}
              />
              {l.label}
            </li>
          ))}
        </ul>
      ) : null}
      {showTable && table ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                {table.columns.map((c, i) => (
                  <th key={c} className={cn('py-1 pr-3 font-medium', i > 0 && 'text-right')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  {r.map((cell, j) => (
                    <td key={j} className={cn('py-1 pr-3', j > 0 && 'text-right tabular-nums')}>
                      {typeof cell === 'number' ? formatNumber(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/** Lines over time, one y-axis. */
export function TrendChart({
  data,
  xKey,
  series,
  height = 240,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Array<{ key: string; label: string; color: string; dashed?: boolean }>;
  height?: number;
}) {
  return (
    <div
      style={{ height }}
      role="img"
      aria-label={`Line chart of ${series.map((s) => s.label).join(' and ')}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey={xKey} tickFormatter={shortDate} minTickGap={24} {...AXIS} />
          <YAxis allowDecimals={false} width={40} {...AXIS} />
          <Tooltip
            cursor={{ stroke: 'var(--chart-axis)' }}
            content={<TooltipBox labelFormat={shortDate} />}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? '5 4' : undefined}
              dot={false}
              activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Vertical bars, grouped when there are several series. */
export function ColumnChart({
  data,
  xKey,
  series,
  height = 240,
  xFormat,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: Array<{ key: string; label: string; color: string }>;
  height?: number;
  xFormat?: (value: string) => string;
}) {
  return (
    <div
      style={{ height }}
      role="img"
      aria-label={`Bar chart of ${series.map((s) => s.label).join(' and ')}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey={xKey} tickFormatter={xFormat} {...AXIS} />
          <YAxis allowDecimals={false} width={40} {...AXIS} />
          <Tooltip
            cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
            content={<TooltipBox labelFormat={xFormat} />}
          />
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color}
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Up to six parts of a whole; smaller parts fold into "Other". Values are labelled beside it. */
export function Donut({
  data,
  labels,
  height = 180,
}: {
  data: Record<string, number>;
  labels?: Record<string, string>;
  height?: number;
}) {
  const sorted = Object.entries(data)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((a, [, v]) => a + v, 0);
  const parts = [
    ...top.map(([key, value]) => ({ key, name: labels?.[key] ?? key, value })),
    ...(rest > 0 ? [{ key: 'other-folded', name: 'Other', value: rest }] : []),
  ];
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (total === 0) return <EmptyChart />;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div style={{ width: height, height }} role="img" aria-label="Donut chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={parts}
              dataKey="value"
              nameKey="name"
              innerRadius="58%"
              outerRadius="100%"
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {parts.map((p, i) => (
                <Cell
                  key={p.key}
                  fill={p.key === 'other-folded' ? 'var(--series-muted)' : SERIES[i]}
                />
              ))}
            </Pie>
            <Tooltip content={<TooltipBox />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-36 flex-1 space-y-1 text-sm">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: p.key === 'other-folded' ? 'var(--series-muted)' : SERIES[i] }}
            />
            <span className="flex-1">{p.name}</span>
            <span className="tabular-nums">{formatNumber(p.value)}</span>
            <span className="w-10 text-right tabular-nums text-muted">
              {Math.round((p.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars with the label and value written out (one hue: magnitude only). */
export function BarList({
  items,
  color = 'var(--series-1)',
  format = formatNumber,
}: {
  items: Array<{ label: string; value: number; hint?: string }>;
  color?: string;
  format?: (value: number) => string;
}) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (max === 0) return <EmptyChart />;
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.label} className="text-sm">
          <div className="mb-0.5 flex justify-between gap-2">
            <span>
              {item.label}
              {item.hint ? <span className="text-muted"> {item.hint}</span> : null}
            </span>
            <span className="tabular-nums font-medium">{format(item.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-line/60" aria-hidden="true">
            <div
              className="h-2 rounded-full"
              style={{
                width: `${(item.value / max) * 100}%`,
                minWidth: item.value ? 4 : 0,
                background: color,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EmptyChart({ text = 'Nothing yet in this period.' }: { text?: string }) {
  return (
    <p className="flex h-24 items-center justify-center rounded-md border border-dashed border-line text-sm text-muted">
      {text}
    </p>
  );
}

/** A progress bar with its numbers written out. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums">
          {formatNumber(value)} / {formatNumber(max)}
        </span>
      </div>
      <div
        className="h-2 rounded-full bg-line/60"
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div
          className="h-2 rounded-full"
          style={{
            width: `${ratio * 100}%`,
            background: ratio >= 1 ? 'var(--success)' : 'var(--series-1)',
          }}
        />
      </div>
    </div>
  );
}

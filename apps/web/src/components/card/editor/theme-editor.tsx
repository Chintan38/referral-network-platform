'use client';

import {
  AVATAR_SHAPES,
  BACKGROUND_PATTERNS,
  BACKGROUND_TYPES,
  BUTTON_STYLES,
  CARD_LAYOUTS,
  THEME_FONTS,
  THEME_PALETTES,
  THREE_MATERIALS,
  type CardSectionId,
  type CardTheme,
} from '@rnp/shared';
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Lock, Upload } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { SECTION_TITLES } from '../card-sections';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage } from '@/lib/use-api';
import { cn } from '@/lib/utils';

export type UploadFn = (file: File) => Promise<{ url: string; kind: 'image' | 'video' }>;

export interface ThemeEditorProps {
  theme: CardTheme;
  onChange: (theme: CardTheme) => void;
  /** Member editor: Pro controls are marked; admins see everything unmarked. */
  mode: 'member' | 'admin';
  pro: boolean;
  onUpload?: UploadFn;
}

const COLOR_LABELS: Record<keyof CardTheme['tokens']['colors'], string> = {
  primary: 'Main colour',
  secondary: 'Second colour',
  accent: 'Accent',
  background: 'Page background',
  surface: 'Sections',
  text: 'Text',
  muted: 'Soft text',
};

const LAYOUT_LABELS: Record<CardTheme['layout']['type'], string> = {
  stacked: 'Profile with cover (stacked)',
  split: 'Split (side panel on wide screens)',
  bento: 'Bento grid',
  tabs: 'Tabs',
  story: 'Story (full-screen pages)',
  'link-list': 'Link list',
  cube: '3D cube (each side a section)',
};

const HEX6 = /^#[0-9a-fA-F]{6}$/;

function label(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).replace(/-/g, ' ');
}

function Panel({
  title,
  locked,
  open,
  children,
}: {
  title: string;
  locked?: boolean;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      className="group rounded-[var(--radius-panel)] border border-line bg-surface"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-medium">
        <span className="flex items-center gap-2">
          {title}
          {locked ? (
            <Badge tone="warning">
              <Lock className="mr-1 size-3" aria-hidden="true" />
              Pro
            </Badge>
          ) : null}
        </span>
        <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="space-y-4 border-t border-line px-4 py-4">{children}</div>
    </details>
  );
}

function Row({
  label: text,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {text}
      </label>
      <div id={`${id}-wrap`} className="[&>*]:w-full">
        {/* The first form control inside takes the label's id. */}
        <LabelTarget id={id}>{children}</LabelTarget>
      </div>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** Passes the id to the single control child so the label is announced. */
function LabelTarget({ id, children }: { id: string; children: ReactNode }) {
  if (children && typeof children === 'object' && 'props' in (children as object)) {
    const el = children as React.ReactElement<{ id?: string }>;
    return <el.type {...el.props} id={el.props.id ?? id} />;
  }
  return <>{children}</>;
}

function ColorField({
  value,
  onChange,
  name,
}: {
  value: string;
  onChange: (value: string) => void;
  name: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={`${name} picker`}
        value={HEX6.test(value) ? value : '#000000'}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-12 shrink-0 cursor-pointer rounded border border-line bg-surface p-0.5"
      />
      <Input
        aria-label={name}
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        className="font-mono text-sm"
      />
    </div>
  );
}

function Slider({
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.05,
  name,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  name: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--brand)]"
      />
      <span className="w-12 text-right text-sm tabular-nums text-muted">
        {Number.isInteger(step) ? value : value.toFixed(2)}
      </span>
    </div>
  );
}

function AssetField({
  value,
  onChange,
  onUpload,
  accept,
  name,
}: {
  value: string | undefined;
  onChange: (url: string | undefined) => void;
  onUpload?: UploadFn;
  accept: string;
  name: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          aria-label={`${name} address`}
          placeholder="https://… or upload"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value.trim() || undefined)}
        />
        {onUpload ? (
          <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium hover:bg-accent">
            <Upload className="size-4" aria-hidden="true" />
            {busy ? 'Uploading…' : 'Upload'}
            <input
              type="file"
              accept={accept}
              className="sr-only"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setBusy(true);
                setError(null);
                try {
                  onChange((await onUpload(file)).url);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        ) : null}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

/** Section order (drag and drop, or the arrow buttons) and visibility. */
function SectionList({
  sections,
  onChange,
}: {
  sections: CardTheme['layout']['sections'];
  onChange: (sections: CardTheme['layout']['sections']) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= sections.length || from === to) return;
    const next = [...sections];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
  };
  return (
    <ol className="space-y-1.5" aria-label="Sections in order">
      {sections.map((s, i) => (
        <li
          key={s.id}
          draggable
          onDragStart={(e) => {
            setDragging(i);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (dragging !== null && dragging !== i) {
              move(dragging, i);
              setDragging(i);
            }
          }}
          onDragEnd={() => setDragging(null)}
          className={cn(
            'flex items-center gap-2 rounded-md border border-line bg-surface px-2 py-1.5',
            dragging === i && 'opacity-60',
            !s.visible && 'text-muted',
          )}
        >
          <GripVertical className="size-4 cursor-grab text-muted" aria-hidden="true" />
          <span className="flex-1 text-sm">{SECTION_TITLES[s.id as CardSectionId]}</span>
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            aria-label={`Move ${SECTION_TITLES[s.id]} up`}
            disabled={i === 0}
            onClick={() => move(i, i - 1)}
          >
            <ArrowUp className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            aria-label={`Move ${SECTION_TITLES[s.id]} down`}
            disabled={i === sections.length - 1}
            onClick={() => move(i, i + 1)}
          >
            <ArrowDown className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            aria-label={s.visible ? `Hide ${SECTION_TITLES[s.id]}` : `Show ${SECTION_TITLES[s.id]}`}
            aria-pressed={s.visible}
            disabled={s.id === 'header'}
            onClick={() =>
              onChange(sections.map((x, j) => (j === i ? { ...x, visible: !x.visible } : x)))
            }
          >
            {s.visible ? (
              <Eye className="size-4" aria-hidden="true" />
            ) : (
              <EyeOff className="size-4" aria-hidden="true" />
            )}
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * Every editable part of a theme as form controls. Used by the member editor and the admin
 * theme builder; the parent keeps the value (with undo and redo) and the preview.
 */
export function ThemeEditor({ theme, onChange, mode, pro, onUpload }: ThemeEditorProps) {
  const locked = mode === 'member' && !pro;
  const edit = (change: (t: CardTheme) => void) => {
    const next = structuredClone(theme);
    change(next);
    onChange(next);
  };
  const t = theme;
  const bg = t.background;

  return (
    <div className="space-y-3">
      {locked ? (
        <p className="rounded-[var(--radius-control)] bg-warning/10 px-3 py-2 text-sm">
          Sections marked Pro can be tried in the preview. Publishing them needs the Pro plan.
        </p>
      ) : null}

      <Panel title="Colours" open>
        <div role="group" aria-label="Ready palettes" className="flex flex-wrap gap-2">
          {THEME_PALETTES.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => edit((x) => void (x.tokens.colors = { ...p.colors }))}
              className="flex items-center gap-1.5 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-xs font-medium hover:bg-accent"
            >
              <span className="flex overflow-hidden rounded-full" aria-hidden="true">
                {[p.colors.primary, p.colors.accent, p.colors.background].map((c) => (
                  <span key={c} className="size-4" style={{ background: c }} />
                ))}
              </span>
              {p.name}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(COLOR_LABELS) as Array<keyof typeof COLOR_LABELS>).map((key) => (
            <Row key={key} label={COLOR_LABELS[key]}>
              <ColorField
                name={COLOR_LABELS[key]}
                value={t.tokens.colors[key]}
                onChange={(v) => edit((x) => void (x.tokens.colors[key] = v))}
              />
            </Row>
          ))}
        </div>
      </Panel>

      <Panel title="Fonts and buttons">
        <datalist id="theme-fonts">
          {THEME_FONTS.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Heading font" hint="Any Google Font name">
            <Input
              list="theme-fonts"
              value={t.tokens.fonts.heading}
              onChange={(e) => edit((x) => void (x.tokens.fonts.heading = e.target.value))}
            />
          </Row>
          <Row label="Body font">
            <Input
              list="theme-fonts"
              value={t.tokens.fonts.body}
              onChange={(e) => edit((x) => void (x.tokens.fonts.body = e.target.value))}
            />
          </Row>
          <Row label="Button style">
            <Select
              value={t.tokens.buttonStyle}
              onChange={(e) => edit((x) => void (x.tokens.buttonStyle = e.target.value as never))}
            >
              {BUTTON_STYLES.map((b) => (
                <option key={b} value={b}>
                  {b === '3d' ? '3D' : label(b)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Avatar shape">
            <Select
              value={t.header.avatarShape}
              onChange={(e) => edit((x) => void (x.header.avatarShape = e.target.value as never))}
            >
              {AVATAR_SHAPES.map((a) => (
                <option key={a} value={a}>
                  {a === 'hex' ? 'Hexagon' : label(a)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Section corners">
            <Slider
              name="Section corners"
              value={t.tokens.radius.card}
              min={0}
              max={48}
              step={1}
              onChange={(v) => edit((x) => void (x.tokens.radius.card = v))}
            />
          </Row>
          <Row label="Button corners">
            <Slider
              name="Button corners"
              value={Math.min(t.tokens.radius.button, 40)}
              min={0}
              max={40}
              step={1}
              onChange={(v) => edit((x) => void (x.tokens.radius.button = v))}
            />
          </Row>
        </div>
      </Panel>

      <Panel title="Sections">
        <p className="text-sm text-muted">
          Drag to reorder, or use the arrows. The header always shows.
        </p>
        <SectionList
          sections={t.layout.sections}
          onChange={(sections) => edit((x) => void (x.layout.sections = sections))}
        />
      </Panel>

      <Panel title="Layout, text sizes and shadows" locked={locked}>
        <Row label="Layout type">
          <Select
            value={t.layout.type}
            onChange={(e) => edit((x) => void (x.layout.type = e.target.value as never))}
          >
            {CARD_LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {LAYOUT_LABELS[l]}
              </option>
            ))}
          </Select>
        </Row>
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Body text size">
            <Slider
              name="Body text size"
              value={t.tokens.fontSizes.base}
              min={12}
              max={22}
              step={1}
              onChange={(v) => edit((x) => void (x.tokens.fontSizes.base = v))}
            />
          </Row>
          <Row label="Name size">
            <Slider
              name="Name size"
              value={t.tokens.fontSizes.heading}
              min={18}
              max={56}
              step={1}
              onChange={(v) => edit((x) => void (x.tokens.fontSizes.heading = v))}
            />
          </Row>
          <Row label="Shadows">
            <Select
              value={t.tokens.shadow}
              onChange={(e) => edit((x) => void (x.tokens.shadow = e.target.value as never))}
            >
              {['none', 'soft', 'medium', 'strong', 'glow'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Spacing">
            <Select
              value={t.tokens.spacing}
              onChange={(e) => edit((x) => void (x.tokens.spacing = e.target.value as never))}
            >
              {['compact', 'comfortable', 'airy'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
        </div>
        <Row label="Header gradient" hint="Leave empty to blend the main and second colours">
          <Input
            placeholder="linear-gradient(135deg, #0b5fff, #00c2a8)"
            value={t.tokens.gradients.hero ?? ''}
            onChange={(e) =>
              edit((x) => {
                const v = e.target.value.trim();
                x.tokens.gradients = { ...x.tokens.gradients, hero: v || undefined };
              })
            }
            className="font-mono text-sm"
          />
        </Row>
      </Panel>

      <Panel title="Header and cover" locked={locked}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Cover">
            <Select
              value={t.header.cover.type}
              onChange={(e) =>
                edit((x) => {
                  const type = e.target.value as CardTheme['header']['cover']['type'];
                  x.header.cover =
                    type === 'none'
                      ? { type }
                      : type === 'gradient'
                        ? {
                            type,
                            value:
                              x.tokens.gradients.hero ??
                              `linear-gradient(135deg, ${x.tokens.colors.primary}, ${x.tokens.colors.secondary})`,
                          }
                        : { type, src: '' };
                })
              }
            >
              <option value="none">None</option>
              <option value="gradient">Gradient</option>
              <option value="image">Picture</option>
              <option value="video">Video</option>
            </Select>
          </Row>
          <Row label="Banner height">
            <Select
              value={t.header.bannerHeight}
              onChange={(e) => edit((x) => void (x.header.bannerHeight = e.target.value as never))}
            >
              {['none', 'small', 'medium', 'large'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
        </div>
        {t.header.cover.type === 'gradient' ? (
          <Row label="Cover gradient">
            <Input
              className="font-mono text-sm"
              value={t.header.cover.value}
              onChange={(e) =>
                edit((x) => void (x.header.cover = { type: 'gradient', value: e.target.value }))
              }
            />
          </Row>
        ) : null}
        {t.header.cover.type === 'image' || t.header.cover.type === 'video' ? (
          <Row
            label={t.header.cover.type === 'video' ? 'Cover video' : 'Cover picture'}
            hint={
              t.header.cover.type === 'video'
                ? 'MP4 or WebM, up to 20 MB. Plays muted.'
                : 'Your card cover picture, if you uploaded one, is used first.'
            }
          >
            <AssetField
              name="Cover"
              accept={
                t.header.cover.type === 'video'
                  ? 'video/mp4,video/webm'
                  : 'image/jpeg,image/png,image/webp'
              }
              value={t.header.cover.src || undefined}
              onUpload={onUpload}
              onChange={(url) =>
                edit((x) => {
                  const cover = x.header.cover as { type: 'image' | 'video'; src: string };
                  cover.src = url ?? '';
                })
              }
            />
          </Row>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Logo position">
            <Select
              value={t.header.logoPosition}
              onChange={(e) => edit((x) => void (x.header.logoPosition = e.target.value as never))}
            >
              {['top-left', 'top-right', 'center', 'beside-name', 'hidden'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Text alignment">
            <Select
              value={t.header.align}
              onChange={(e) => edit((x) => void (x.header.align = e.target.value as never))}
            >
              <option value="center">Centre</option>
              <option value="left">Left</option>
            </Select>
          </Row>
          <Row label="Cover tint colour">
            <ColorField
              name="Cover tint colour"
              value={t.header.overlay.color}
              onChange={(v) => edit((x) => void (x.header.overlay.color = v))}
            />
          </Row>
          <Row label="Cover tint strength">
            <Slider
              name="Cover tint strength"
              value={t.header.overlay.opacity}
              max={0.9}
              onChange={(v) => edit((x) => void (x.header.overlay.opacity = v))}
            />
          </Row>
        </div>
      </Panel>

      <Panel title="Background" locked={locked}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Background type">
            <Select
              value={bg.type}
              onChange={(e) =>
                edit((x) => {
                  const type = e.target.value as CardTheme['background']['type'];
                  x.background.type = type;
                  const c = x.tokens.colors;
                  if (type === 'solid') x.background.color ??= c.background;
                  if (type === 'gradient')
                    x.background.gradient ??= `linear-gradient(160deg, ${c.background}, ${c.surface})`;
                  if (type === 'pattern') {
                    x.background.pattern ??= 'dots';
                    x.background.color ??= c.background;
                  }
                  if (type === 'animated-gradient' || type === 'particles')
                    x.background.colors ??= [c.primary, c.accent, c.secondary];
                })
              }
            >
              {BACKGROUND_TYPES.map((b) => (
                <option key={b} value={b}>
                  {label(b)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Animation speed">
            <Select
              value={bg.speed}
              onChange={(e) => edit((x) => void (x.background.speed = e.target.value as never))}
            >
              {['slow', 'medium', 'fast'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
        </div>
        {bg.type === 'solid' || bg.type === 'pattern' || bg.type === 'particles' ? (
          <Row label="Background colour">
            <ColorField
              name="Background colour"
              value={bg.color ?? t.tokens.colors.background}
              onChange={(v) => edit((x) => void (x.background.color = v))}
            />
          </Row>
        ) : null}
        {bg.type === 'gradient' ? (
          <Row label="Gradient">
            <Input
              className="font-mono text-sm"
              value={bg.gradient ?? ''}
              onChange={(e) => edit((x) => void (x.background.gradient = e.target.value))}
            />
          </Row>
        ) : null}
        {bg.type === 'pattern' ? (
          <Row label="Pattern">
            <Select
              value={bg.pattern ?? 'dots'}
              onChange={(e) => edit((x) => void (x.background.pattern = e.target.value as never))}
            >
              {BACKGROUND_PATTERNS.map((p) => (
                <option key={p} value={p}>
                  {label(p)}
                </option>
              ))}
            </Select>
          </Row>
        ) : null}
        {bg.type === 'image' || bg.type === 'video' ? (
          <Row label={bg.type === 'video' ? 'Background video' : 'Background picture'}>
            <AssetField
              name="Background"
              accept={
                bg.type === 'video' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'
              }
              value={bg.src}
              onUpload={onUpload}
              onChange={(url) => edit((x) => void (x.background.src = url))}
            />
          </Row>
        ) : null}
        {bg.type === 'animated-gradient' || bg.type === 'particles' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {(bg.colors ?? []).map((c, i) => (
              <Row key={i} label={`Colour ${i + 1}`}>
                <ColorField
                  name={`Colour ${i + 1}`}
                  value={c}
                  onChange={(v) =>
                    edit((x) => {
                      x.background.colors = (x.background.colors ?? []).map((y, j) =>
                        j === i ? v : y,
                      );
                    })
                  }
                />
              </Row>
            ))}
          </div>
        ) : null}
      </Panel>

      <Panel title="Effects and animation" locked={locked}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ['tilt', '3D tilt'],
              ['parallax', 'Parallax'],
              ['glass', 'Glass'],
              ['rotate', 'Rotating ring'],
              ['floatingDepth', 'Floating depth'],
            ] as const
          ).map(([key, name]) => (
            <Row key={key} label={name}>
              <Slider
                name={name}
                value={t.effects[key]}
                onChange={(v) => edit((x) => void (x.effects[key] = v))}
              />
            </Row>
          ))}
          <Row label="Hover">
            <Select
              value={t.effects.hover}
              onChange={(e) => edit((x) => void (x.effects.hover = e.target.value as never))}
            >
              {['none', 'lift', 'glow', 'scale'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="On scroll">
            <Select
              value={t.effects.scroll}
              onChange={(e) => edit((x) => void (x.effects.scroll = e.target.value as never))}
            >
              {['none', 'fade', 'slide', 'zoom'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
        </div>
        <div className="flex items-center gap-3">
          <Switch
            id="effect-flip"
            checked={t.effects.flip}
            onCheckedChange={(on) => edit((x) => void (x.effects.flip = on))}
          />
          <label htmlFor="effect-flip" className="text-sm font-medium">
            Flip the profile to show a QR code on the back
          </label>
        </div>
        <p className="text-xs text-muted">
          Visitors who prefer less motion always get a still card.
        </p>
      </Panel>

      <Panel title="Component styles" locked={locked}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Row label="Services">
            <Select
              value={t.components.serviceCard}
              onChange={(e) =>
                edit((x) => void (x.components.serviceCard = e.target.value as never))
              }
            >
              {['plain', 'icon', 'card', 'numbered'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Gallery">
            <Select
              value={t.components.gallery}
              onChange={(e) => edit((x) => void (x.components.gallery = e.target.value as never))}
            >
              {['grid', 'carousel', 'masonry'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Testimonials">
            <Select
              value={t.components.testimonials}
              onChange={(e) =>
                edit((x) => void (x.components.testimonials = e.target.value as never))
              }
            >
              {['slider', 'list'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Icons">
            <Select
              value={t.components.icons}
              onChange={(e) => edit((x) => void (x.components.icons = e.target.value as never))}
            >
              {['line', 'filled', 'duotone'].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          </Row>
        </div>
      </Panel>

      {t.meta.category === '3d' || mode === 'admin' ? (
        <Panel title="3D scene" locked={locked}>
          <div className="flex items-center gap-3">
            <Switch
              id="three-on"
              checked={t.three !== null}
              onCheckedChange={(on) =>
                edit((x) => {
                  x.three = on
                    ? {
                        model: 'card',
                        material: 'plastic',
                        lighting: 'studio',
                        rotationSpeed: 0.6,
                        logoExtrusion: 0.3,
                        interaction: 'pointer',
                      }
                    : null;
                })
              }
            />
            <label htmlFor="three-on" className="text-sm font-medium">
              Show a 3D card or logo (phones that cannot draw it get the normal card)
            </label>
          </div>
          {t.three ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Row label="Model">
                <Select
                  value={t.three.model}
                  onChange={(e) => edit((x) => void (x.three!.model = e.target.value as never))}
                >
                  <option value="card">Card</option>
                  <option value="logo">Logo</option>
                </Select>
              </Row>
              <Row label="Material">
                <Select
                  value={t.three.material}
                  onChange={(e) => edit((x) => void (x.three!.material = e.target.value as never))}
                >
                  {THREE_MATERIALS.map((m) => (
                    <option key={m} value={m}>
                      {label(m)}
                    </option>
                  ))}
                </Select>
              </Row>
              <Row label="Lighting">
                <Select
                  value={t.three.lighting}
                  onChange={(e) => edit((x) => void (x.three!.lighting = e.target.value as never))}
                >
                  {['studio', 'soft', 'dramatic'].map((s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ))}
                </Select>
              </Row>
              <Row label="Interaction">
                <Select
                  value={t.three.interaction}
                  onChange={(e) =>
                    edit((x) => void (x.three!.interaction = e.target.value as never))
                  }
                >
                  <option value="none">Turns by itself</option>
                  <option value="pointer">Follows finger or mouse</option>
                  <option value="drag">Drag to turn</option>
                  <option value="tap-flip">Tap to flip</option>
                </Select>
              </Row>
              <Row label="Rotation speed">
                <Slider
                  name="Rotation speed"
                  value={t.three.rotationSpeed}
                  max={2}
                  onChange={(v) => edit((x) => void (x.three!.rotationSpeed = v))}
                />
              </Row>
              <Row label="Logo depth">
                <Slider
                  name="Logo depth"
                  value={t.three.logoExtrusion}
                  onChange={(v) => edit((x) => void (x.three!.logoExtrusion = v))}
                />
              </Row>
              <Row label="Material colour">
                <ColorField
                  name="Material colour"
                  value={t.three.color ?? t.tokens.colors.primary}
                  onChange={(v) => edit((x) => void (x.three!.color = v))}
                />
              </Row>
            </div>
          ) : null}
        </Panel>
      ) : null}

      <Panel title="Custom CSS" locked={locked}>
        <p className="text-sm text-muted">
          Applies only to this card. Imports, scripts and outside files except https pictures are
          removed.
        </p>
        <Textarea
          aria-label="Custom CSS"
          className="min-h-40 font-mono text-sm"
          placeholder=".crd-name { letter-spacing: 1px; }"
          value={t.custom?.css ?? ''}
          maxLength={20000}
          onChange={(e) =>
            edit((x) => void (x.custom = e.target.value ? { css: e.target.value } : null))
          }
        />
      </Panel>
    </div>
  );
}

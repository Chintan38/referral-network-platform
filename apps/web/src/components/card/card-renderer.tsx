'use client';

/* eslint-disable @next/next/no-img-element */
import {
  CARD_SOURCES,
  googleFontsUrl,
  scopeCardCss,
  validateCardTheme,
  type CardEventType,
  type CardSectionId,
  type CardSource,
  type CardTheme,
  type PublicCardView,
} from '@rnp/shared';
import { ChevronDown, ChevronLeft, ChevronRight, QrCode, RotateCcw } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import './card.css';
import {
  CardBackground,
  ThreeSlot,
  useReducedMotion,
  useScrollReveal,
  useTilt,
} from './card-effects';
import {
  CardSection,
  ContactActions,
  QrImage,
  SECTION_TITLES,
  ShareButton,
  fileUrl,
  hasContent,
  type CardContextValue,
} from './card-sections';
import { themeAttributes, themeVariables } from './theme-style';

/** Used when a stored theme no longer validates, so the card still shows. */
export const FALLBACK_THEME: CardTheme = {
  schemaVersion: 1,
  meta: {
    id: 'fallback',
    name: 'Simple',
    category: 'general',
    tags: [],
    previewImage: null,
    tier: 'free',
    version: '1.0.0',
    author: 'Platform',
  },
  tokens: {
    colors: {
      primary: '#1d4ed8',
      secondary: '#1e3a8a',
      accent: '#f59e0b',
      background: '#f5f6f8',
      surface: '#ffffff',
      text: '#111827',
      muted: '#6b7280',
    },
    gradients: {},
    fonts: { heading: 'Inter', body: 'Inter' },
    fontSizes: { base: 16, heading: 28 },
    radius: { card: 16, button: 10 },
    shadow: 'soft',
    spacing: 'comfortable',
    buttonStyle: 'filled',
  },
  layout: {
    type: 'stacked',
    sections: (
      [
        'header',
        'contact',
        'about',
        'services',
        'products',
        'gallery',
        'video',
        'testimonials',
        'badges',
        'social',
        'payment',
        'leadForm',
        'appointment',
        'qr',
      ] as const
    ).map((id) => ({ id, visible: true })),
  },
  header: {
    cover: { type: 'none' },
    logoPosition: 'top-right',
    avatarShape: 'circle',
    bannerHeight: 'small',
    overlay: { color: '#000000', opacity: 0 },
    align: 'center',
  },
  background: { type: 'solid', color: '#f5f6f8', speed: 'medium' },
  effects: {
    tilt: 0,
    parallax: 0,
    glass: 0,
    flip: false,
    rotate: 0,
    floatingDepth: 0,
    hover: 'none',
    scroll: 'none',
  },
  components: { serviceCard: 'plain', gallery: 'grid', testimonials: 'list', icons: 'line' },
  three: null,
  custom: null,
};

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '•'
  );
}

function sourceFromUrl(): CardSource {
  if (typeof window === 'undefined') return 'link';
  const src = new URLSearchParams(window.location.search).get('src');
  return (CARD_SOURCES as readonly string[]).includes(src ?? '') ? (src as CardSource) : 'link';
}

const NO_TRACK_KEY = 'rnp-card-no-track';

/** The visitor chose "Do not count my visits" on a card that offers it. */
export function visitorOptedOut(): boolean {
  try {
    return window.localStorage.getItem(NO_TRACK_KEY) === '1';
  } catch {
    return false;
  }
}

function setVisitorOptOut(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(NO_TRACK_KEY, '1');
    else window.localStorage.removeItem(NO_TRACK_KEY);
  } catch {
    // Private mode: nothing to remember.
  }
}

/** Whether visits to this card may be counted at all. */
export function countsVisits(view: Pick<PublicCardView, 'content'>): boolean {
  if (view.content.privacy?.analytics === false) return false;
  return !(view.content.privacy?.visitorOptOut && visitorOptedOut());
}

/** "Do not count my visits": shown when the owner lets visitors opt out. */
function VisitorOptOut() {
  const [optedOut, setOptedOut] = useState(false);
  useEffect(() => {
    // Read after mounting so the server and first client render match.
    const id = window.setTimeout(() => setOptedOut(visitorOptedOut()), 0);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <p>
      <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={optedOut}
          onChange={(e) => {
            setVisitorOptOut(e.target.checked);
            setOptedOut(e.target.checked);
          }}
        />
        Do not count my visits to this card
      </label>
    </p>
  );
}

/** Sends a tap or view to the API without delaying navigation. */
export function sendCardEvent(username: string, type: CardEventType): void {
  try {
    void fetch(`/v1/public/cards/${encodeURIComponent(username)}/events`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type, source: sourceFromUrl() }),
    }).catch(() => undefined);
  } catch {
    // Counting is best effort.
  }
}

function Header({
  ctx,
  reducedMotion,
  showQuickActions,
}: {
  ctx: CardContextValue;
  reducedMotion: boolean;
  showQuickActions: boolean;
}) {
  const { view } = ctx;
  const theme = view.theme;
  const h = theme.header;
  const c = view.content;
  const name = c.displayName ?? 'Your name';
  const subtitle = [c.designation, c.companyName].filter(Boolean).join(' · ');
  const photo = fileUrl(view, c.photoFileId);
  const logo = fileUrl(view, c.logoFileId);
  const cover = fileUrl(view, c.coverFileId);
  const tiltRef = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState(false);
  useTilt(tiltRef, theme.effects.tilt, !reducedMotion);

  const coverNode = (() => {
    if (cover) return <img src={cover} alt="" />;
    switch (h.cover.type) {
      case 'image':
        return <img src={h.cover.src} alt="" />;
      case 'video':
        return reducedMotion ? (
          h.cover.poster ? (
            <img src={h.cover.poster} alt="" />
          ) : null
        ) : (
          <video
            src={h.cover.src}
            poster={h.cover.poster}
            autoPlay
            muted
            loop
            playsInline
            aria-hidden="true"
          />
        );
      default:
        return null;
    }
  })();
  const coverStyle =
    h.cover.type === 'gradient' && !cover ? { background: h.cover.value } : undefined;
  const logoImg = (position: string) =>
    logo && h.logoPosition === position ? (
      <img
        src={logo}
        alt={c.companyName ? `${c.companyName} logo` : 'Logo'}
        className={`crd-logo crd-logo--${position}`}
      />
    ) : null;

  const front = (
    <div className="crd-identity">
      {logoImg('center')}
      <div className="crd-avatar-wrap">
        {theme.effects.rotate > 0 && !reducedMotion ? (
          <span className="crd-avatar-ring" aria-hidden="true" />
        ) : null}
        {photo ? (
          <img className="crd-avatar" src={photo} alt={name} />
        ) : (
          <div className="crd-avatar crd-avatar-initials" aria-hidden="true">
            {initials(name)}
          </div>
        )}
      </div>
      <div className="crd-name-row">
        <h1 className="crd-name">{name}</h1>
        {logoImg('beside-name')}
      </div>
      {subtitle ? <p className="crd-role">{subtitle}</p> : null}
      {c.tagline ? <p className="crd-tagline">{c.tagline}</p> : null}
      {showQuickActions && hasContent('contact', ctx) ? (
        <div style={{ marginTop: 14 }}>
          <ContactActions ctx={ctx} compact />
        </div>
      ) : null}
      {theme.effects.flip ? (
        <button
          type="button"
          className="crd-btn crd-btn--quiet"
          style={{ marginTop: 12 }}
          onClick={() => setFlipped(true)}
          aria-label="Show the QR code side"
        >
          <QrCode size={16} aria-hidden="true" /> Flip for QR
        </button>
      ) : null}
    </div>
  );

  return (
    <header className="crd-header crd-reveal" data-section="header">
      <div className="crd-cover" style={coverStyle}>
        {coverNode}
        <div
          className="crd-cover-overlay"
          style={{ background: h.overlay.color, opacity: h.overlay.opacity }}
        />
      </div>
      {logoImg('top-left')}
      {logoImg('top-right')}
      <div ref={tiltRef} className={theme.effects.tilt > 0 ? 'crd-tilt' : undefined}>
        {theme.effects.flip ? (
          <div className={`crd-flip${flipped ? ' is-flipped' : ''}`}>
            <div className="crd-flip-inner">
              <div aria-hidden={flipped}>{front}</div>
              <div
                className="crd-flip-back crd-identity"
                aria-hidden={!flipped}
                style={{ paddingTop: 16 }}
              >
                <div className="crd-section crd-qr">
                  <QrImage
                    value={
                      view.url.startsWith('http')
                        ? view.url
                        : `${typeof window === 'undefined' ? '' : window.location.origin}${view.url}`
                    }
                    label="QR code that opens this card"
                  />
                  <strong>{name}</strong>
                  <div className="crd-actions" style={{ width: '100%' }}>
                    <ShareButton ctx={ctx} />
                    <button
                      type="button"
                      className="crd-btn crd-btn--quiet"
                      onClick={() => setFlipped(false)}
                    >
                      <RotateCcw size={16} aria-hidden="true" /> Back
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          front
        )}
      </div>
      <ThreeSlot
        theme={theme}
        title={name}
        subtitle={subtitle}
        logoUrl={logo}
        reducedMotion={reducedMotion}
      />
    </header>
  );
}

const GROUPS: Array<{ key: string; label: string; ids: CardSectionId[] }> = [
  { key: 'about', label: 'About', ids: ['about', 'badges', 'testimonials', 'video', 'social'] },
  { key: 'work', label: 'Work', ids: ['services', 'products', 'gallery'] },
  {
    key: 'contact',
    label: 'Contact',
    ids: ['contact', 'leadForm', 'appointment', 'payment', 'qr'],
  },
];

function groupSections(ids: CardSectionId[]) {
  const groups: Array<{ key: string; label: string; ids: CardSectionId[] }> = [];
  for (const id of ids) {
    const def = GROUPS.find((g) => g.ids.includes(id));
    if (!def) continue;
    let group = groups.find((g) => g.key === def.key);
    if (!group) {
      group = { key: def.key, label: def.label, ids: [] };
      groups.push(group);
    }
    group.ids.push(id);
  }
  return groups;
}

function Sections({ ids, ctx }: { ids: CardSectionId[]; ctx: CardContextValue }) {
  return (
    <>
      {ids.map((id) => (
        <CardSection key={id} id={id} ctx={ctx} />
      ))}
    </>
  );
}

function TabsLayout({
  header,
  ids,
  ctx,
}: {
  header: ReactNode;
  ids: CardSectionId[];
  ctx: CardContextValue;
}) {
  const groups = groupSections(ids);
  const [active, setActive] = useState(groups[0]?.key ?? '');
  const tabsId = useId();
  const current = groups.find((g) => g.key === active) ?? groups[0];
  return (
    <>
      {header}
      {groups.length > 0 ? (
        <>
          <div role="tablist" className="crd-tablist" aria-label="Card sections">
            {groups.map((g) => (
              <button
                key={g.key}
                role="tab"
                type="button"
                className="crd-tab"
                id={`${tabsId}-${g.key}`}
                aria-selected={g.key === current?.key}
                aria-controls={`${tabsId}-panel`}
                onClick={() => setActive(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${tabsId}-panel`}
            aria-labelledby={`${tabsId}-${current?.key}`}
            className="crd-body"
            style={{ paddingTop: 'var(--crd-gap)' }}
          >
            <Sections ids={current?.ids ?? []} ctx={ctx} />
          </div>
        </>
      ) : null}
    </>
  );
}

function LinkListLayout({
  header,
  ids,
  ctx,
}: {
  header: ReactNode;
  ids: CardSectionId[];
  ctx: CardContextValue;
}) {
  return (
    <>
      {header}
      <div className="crd-links">
        {ids
          .filter((id) => id !== 'contact')
          .map((id) => (
            <details key={id} className="crd-link-item crd-reveal">
              <summary>
                <span className="crd-btn">
                  {SECTION_TITLES[id]}
                  <ChevronDown size={18} aria-hidden="true" />
                </span>
              </summary>
              <CardSection id={id} ctx={ctx} />
            </details>
          ))}
      </div>
    </>
  );
}

function StoryLayout({
  header,
  ids,
  ctx,
}: {
  header: ReactNode;
  ids: CardSectionId[];
  ctx: CardContextValue;
}) {
  const slides = ['header', ...ids] as CardSectionId[];
  const [current, setCurrent] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = container.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { root: el, threshold: 0.6 },
    );
    el.querySelectorAll('.crd-story-slide').forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [slides.length]);
  const go = (index: number) => {
    container.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <div className="crd-story">
      <nav className="crd-story-bars" aria-label="Card pages">
        {slides.map((id, i) => (
          <button
            key={id}
            type="button"
            className="crd-story-bar"
            aria-current={i === current}
            aria-label={`Go to ${SECTION_TITLES[id]}`}
            onClick={() => go(i)}
          />
        ))}
      </nav>
      <div ref={container} className="crd-story-slides">
        {slides.map((id, i) => (
          <div key={id} className="crd-story-slide" data-index={i}>
            {id === 'header' ? header : <CardSection id={id} ctx={ctx} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function CubeLayout({
  header,
  ids,
  ctx,
  reducedMotion,
}: {
  header: ReactNode;
  ids: CardSectionId[];
  ctx: CardContextValue;
  reducedMotion: boolean;
}) {
  const faces = [
    { key: 'me', label: 'Profile', ids: [] as CardSectionId[] },
    ...groupSections(ids),
  ].slice(0, 4);
  const [index, setIndex] = useState(0);
  const cube = useRef<HTMLDivElement>(null);
  const [half, setHalf] = useState(200);
  useEffect(() => {
    const el = cube.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHalf(el.clientWidth / 2));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const step = (delta: number) => setIndex((i) => (i + delta + faces.length) % faces.length);
  return (
    <>
      <div className="crd-cube-stage">
        <div
          ref={cube}
          className="crd-cube"
          style={
            reducedMotion
              ? undefined
              : { transform: `translateZ(-${half}px) rotateY(${-index * 90}deg)` }
          }
        >
          {faces.map((face, i) => (
            <div
              key={face.key}
              className="crd-cube-face"
              aria-hidden={i !== index}
              inert={i !== index}
              style={
                reducedMotion
                  ? { display: i === index ? 'flex' : 'none', position: 'relative' }
                  : { transform: `rotateY(${i * 90}deg) translateZ(${half}px)` }
              }
            >
              {face.key === 'me' ? header : <Sections ids={face.ids} ctx={ctx} />}
            </div>
          ))}
        </div>
      </div>
      <div className="crd-cube-nav">
        <button
          type="button"
          className="crd-btn crd-btn--quiet"
          onClick={() => step(-1)}
          aria-label="Previous side"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        {faces.map((face, i) => (
          <button
            key={face.key}
            type="button"
            className="crd-cube-dot"
            aria-current={i === index}
            aria-label={face.label}
            onClick={() => setIndex(i)}
          />
        ))}
        <button
          type="button"
          className="crd-btn crd-btn--quiet"
          onClick={() => step(1)}
          aria-label="Next side"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

export interface CardRendererProps {
  view: PublicCardView;
  /** Leads, bookings and tap counting work only on the live card. */
  interactive?: boolean;
  /** Shown above the card, e.g. the demo or preview bar. */
  banner?: ReactNode;
  footer?: ReactNode;
  /** Drawn inside an editor preview frame of this height (px) instead of the window. */
  embeddedHeight?: number;
}

/** The one card renderer: draws any valid theme with any card content. */
export function CardRenderer({
  view: rawView,
  interactive = true,
  banner,
  footer,
  embeddedHeight,
}: CardRendererProps) {
  const reducedMotion = useReducedMotion();
  const scope = `crd-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const root = useRef<HTMLDivElement>(null);

  const { view, invalid } = useMemo(() => {
    const result = validateCardTheme(rawView.theme);
    return result.ok
      ? { view: { ...rawView, theme: result.theme }, invalid: false }
      : { view: { ...rawView, theme: FALLBACK_THEME }, invalid: true };
  }, [rawView]);
  const theme = view.theme;

  const ctx = useMemo<CardContextValue>(
    () => ({
      view,
      interactive: interactive && !view.demo,
      track: (type) => {
        if (interactive && !view.demo && countsVisits(view)) sendCardEvent(view.username, type);
      },
    }),
    [view, interactive],
  );

  const visible = theme.layout.sections
    .filter((s) => s.visible && s.id !== 'header')
    .map((s) => s.id)
    .filter((id) => hasContent(id, ctx));

  useScrollReveal(
    root,
    theme.effects.scroll !== 'none' && !reducedMotion,
    `${theme.meta.id}:${visible.join(',')}`,
  );

  const customCss = useMemo(
    () => (theme.custom?.css ? scopeCardCss(theme.custom.css, `.${scope}`) : ''),
    [theme.custom, scope],
  );

  const layout = theme.layout.type;
  const header = (
    <Header
      ctx={ctx}
      reducedMotion={reducedMotion}
      showQuickActions={layout === 'link-list' || layout === 'cube' || layout === 'story'}
    />
  );

  let body: ReactNode;
  switch (layout) {
    case 'split': {
      const asideIds: CardSectionId[] = visible.filter((id) => id === 'contact' || id === 'qr');
      const mainIds = visible.filter((id) => !asideIds.includes(id));
      body = (
        <div className="crd-split">
          <div className="crd-split-aside">
            {header}
            <div className="crd-body" style={{ padding: 0 }}>
              <Sections ids={asideIds} ctx={ctx} />
            </div>
          </div>
          <div className="crd-body">
            <Sections ids={mainIds} ctx={ctx} />
          </div>
        </div>
      );
      break;
    }
    case 'bento':
      body = (
        <>
          {header}
          <div className="crd-bento">
            <Sections ids={visible} ctx={ctx} />
          </div>
        </>
      );
      break;
    case 'tabs':
      body = <TabsLayout header={header} ids={visible} ctx={ctx} />;
      break;
    case 'link-list':
      body = <LinkListLayout header={header} ids={visible} ctx={ctx} />;
      break;
    case 'story':
      body = <StoryLayout header={header} ids={visible} ctx={ctx} />;
      break;
    case 'cube':
      body = <CubeLayout header={header} ids={visible} ctx={ctx} reducedMotion={reducedMotion} />;
      break;
    default:
      body = (
        <>
          {header}
          <div className="crd-body">
            <Sections ids={visible} ctx={ctx} />
          </div>
        </>
      );
  }

  return (
    <div
      ref={root}
      className={`crd ${scope}`}
      style={
        embeddedHeight
          ? { ...themeVariables(theme), ['--crd-vh' as string]: `${embeddedHeight}px` }
          : themeVariables(theme)
      }
      data-embedded={embeddedHeight ? 'true' : undefined}
      {...themeAttributes(theme, reducedMotion)}
      data-theme-id={theme.meta.id}
      data-invalid-theme={invalid ? 'true' : undefined}
    >
      <link rel="stylesheet" href={googleFontsUrl(theme)} precedence="default" />
      {customCss ? <style>{customCss}</style> : null}
      {banner}
      <CardBackground theme={theme} reducedMotion={reducedMotion} />
      <main className="crd-shell">{body}</main>
      {footer || (interactive && view.content.privacy?.visitorOptOut) ? (
        <footer className="crd-footer">
          {interactive && !view.demo && view.content.privacy?.visitorOptOut ? (
            <VisitorOptOut />
          ) : null}
          {footer}
        </footer>
      ) : null}
    </div>
  );
}

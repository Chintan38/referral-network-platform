import type { CardTheme } from '@rnp/shared';
import type { CSSProperties } from 'react';

/** Parses #rgb, #rrggbb(aa) and rgb()/rgba() into 0..255 channels. */
export function parseColor(value: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join('');
    if (h.length < 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Black or white, whichever reads better on `background`. */
export function readableOn(background: string): string {
  const rgb = parseColor(background);
  if (!rgb) return '#ffffff';
  const l = luminance(rgb);
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? '#ffffff' : '#111111';
}

export function isDark(color: string): boolean {
  const rgb = parseColor(color);
  return rgb ? luminance(rgb) < 0.25 : false;
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseColor(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

const SPEED_SECONDS = { slow: 30, medium: 18, fast: 9 } as const;

function shadowFor(theme: CardTheme): string {
  const dark = isDark(theme.tokens.colors.background);
  const a = dark ? 0.45 : 0.08;
  switch (theme.tokens.shadow) {
    case 'none':
      return 'none';
    case 'soft':
      return `0 2px 10px rgba(0,0,0,${a})`;
    case 'medium':
      return `0 8px 24px rgba(0,0,0,${a * 1.6})`;
    case 'strong':
      return `0 18px 44px rgba(0,0,0,${a * 2.4})`;
    case 'glow':
      return `0 0 0 1px ${withAlpha(theme.tokens.colors.primary, 0.35)}, 0 10px 34px ${withAlpha(theme.tokens.colors.primary, 0.35)}`;
  }
}

/** CSS custom properties every card style reads (see card.css). */
export function themeVariables(theme: CardTheme): CSSProperties {
  const { colors, fonts, fontSizes, radius, gradients } = theme.tokens;
  const vars: Record<string, string> = {
    '--crd-primary': colors.primary,
    '--crd-secondary': colors.secondary,
    '--crd-accent': colors.accent,
    '--crd-bg': colors.background,
    '--crd-surface': colors.surface,
    '--crd-text': colors.text,
    '--crd-muted': colors.muted,
    '--crd-on-primary': readableOn(colors.primary),
    '--crd-hero':
      gradients.hero ?? `linear-gradient(135deg, ${colors.primary}, ${colors.secondary})`,
    '--crd-font-heading': `'${fonts.heading}'`,
    '--crd-font-body': `'${fonts.body}'`,
    '--crd-fs-base': `${fontSizes.base}px`,
    '--crd-fs-heading': `${fontSizes.heading}px`,
    '--crd-radius': `${radius.card}px`,
    '--crd-radius-btn': `${radius.button}px`,
    '--crd-shadow': shadowFor(theme),
    '--crd-glass': String(theme.effects.glass),
    '--crd-depth': String(theme.effects.floatingDepth),
    '--crd-speed': `${SPEED_SECONDS[theme.background.speed]}s`,
    '--crd-rotate-speed': `${Math.max(2, 14 - theme.effects.rotate * 12)}s`,
    '--crd-align': theme.header.align,
    '--crd-justify': theme.header.align === 'center' ? 'center' : 'flex-start',
  };
  return vars as CSSProperties;
}

/** data-* attributes the stylesheet switches on. */
export function themeAttributes(theme: CardTheme, reducedMotion: boolean): Record<string, string> {
  return {
    'data-layout': theme.layout.type,
    'data-spacing': theme.tokens.spacing,
    'data-button': theme.tokens.buttonStyle,
    'data-avatar': theme.header.avatarShape,
    'data-banner': theme.header.bannerHeight,
    'data-glass': String(theme.effects.glass > 0),
    'data-hover': theme.effects.hover,
    'data-scroll': reducedMotion ? 'none' : theme.effects.scroll,
    'data-float': String(!reducedMotion && theme.effects.floatingDepth > 0),
    'data-service': theme.components.serviceCard,
    'data-icons': theme.components.icons,
  };
}

function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** CSS background for a pattern, drawn from validated theme colours only. */
export function patternBackground(
  pattern: NonNullable<CardTheme['background']['pattern']>,
  base: string,
  ink: string,
): CSSProperties {
  const faint = withAlpha(ink, 0.16);
  switch (pattern) {
    case 'dots':
      return {
        backgroundColor: base,
        backgroundImage: `radial-gradient(${faint} 1.6px, transparent 1.8px)`,
        backgroundSize: '18px 18px',
      };
    case 'grid':
      return {
        backgroundColor: base,
        backgroundImage: `linear-gradient(${faint} 1px, transparent 1px), linear-gradient(90deg, ${faint} 1px, transparent 1px)`,
        backgroundSize: '24px 24px',
      };
    case 'diagonal':
      return {
        backgroundColor: base,
        backgroundImage: `repeating-linear-gradient(45deg, ${faint} 0 2px, transparent 2px 14px)`,
      };
    case 'waves':
      return {
        backgroundColor: base,
        backgroundImage: svgUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="24"><path d="M0 12 Q20 0 40 12 T80 12" fill="none" stroke="${faint}" stroke-width="2"/></svg>`,
        ),
      };
    case 'circuit':
      return {
        backgroundColor: base,
        backgroundImage: svgUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" fill="none" stroke="${faint}" stroke-width="1.5"><path d="M0 30h18l6-6h12M30 0v14l8 8v38M60 42H44"/><circle cx="38" cy="24" r="2.5"/><circle cx="44" cy="42" r="2.5"/><circle cx="18" cy="30" r="2.5"/></svg>`,
        ),
      };
    case 'paisley':
      return {
        backgroundColor: base,
        backgroundImage: svgUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" fill="none" stroke="${faint}" stroke-width="1.5"><path d="M24 50c-12 0-16-14-8-22s24-6 26 8c2 10-6 22-20 26 8-4 10-10 6-12"/><circle cx="26" cy="38" r="3"/><path d="M58 10c6 0 8 7 4 11s-12 3-13-4"/></svg>`,
        ),
      };
  }
}

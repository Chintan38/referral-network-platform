import type { CardTheme } from '@rnp/shared';

/**
 * Preview images drawn from a theme's tokens and layout, so every theme (including ones admins
 * add later) has a preview without uploading an image. Also draws the placeholder images that
 * demo content uses.
 */

const W = 360;
const H = 640;

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** SVG paint for a CSS-like value: colours pass through; gradients become their first colour. */
function paint(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  if (!value.includes('gradient')) return value;
  const match = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(value);
  return match?.[1] ?? fallback;
}

function gradientColors(value: string | undefined): string[] {
  if (!value) return [];
  return [...value.matchAll(/(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/g)].map((m) => m[1]!);
}

function avatar(
  shape: CardTheme['header']['avatarShape'],
  cx: number,
  cy: number,
  r: number,
  fill: string,
) {
  switch (shape) {
    case 'circle':
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#ffffff" stroke-width="4"/>`;
    case 'square':
      return `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" fill="${fill}" stroke="#ffffff" stroke-width="4"/>`;
    case 'rounded':
      return `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" rx="${r / 2.5}" fill="${fill}" stroke="#ffffff" stroke-width="4"/>`;
    case 'hex': {
      const points = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${points}" fill="${fill}" stroke="#ffffff" stroke-width="4"/>`;
    }
  }
}

function button(theme: CardTheme, x: number, y: number, w: number, h: number, label: string) {
  const c = theme.tokens.colors;
  const style = theme.tokens.buttonStyle;
  const r = style === 'pill' ? h / 2 : Math.min(theme.tokens.radius.button, h / 2);
  const text = `<text x="${x + w / 2}" y="${y + h / 2 + 4}" font-size="11" text-anchor="middle" font-family="${esc(theme.tokens.fonts.body)}, sans-serif" fill="${style === 'outline' ? c.primary : style === 'glass' ? c.text : '#ffffff'}">${esc(label)}</text>`;
  switch (style) {
    case 'outline':
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${c.primary}" stroke-width="1.5"/>${text}`;
    case 'glass':
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#ffffff" fill-opacity="0.18" stroke="#ffffff" stroke-opacity="0.4"/>${text}`;
    case '3d':
      return `<rect x="${x}" y="${y + 3}" width="${w}" height="${h}" rx="${r}" fill="${c.secondary}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c.primary}"/>${text}`;
    default:
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c.primary}"/>${text}`;
  }
}

function panels(theme: CardTheme, top: number): string {
  const c = theme.tokens.colors;
  const r = Math.min(theme.tokens.radius.card, 18);
  const surfaceOpacity = theme.effects.glass > 0 ? 0.35 : 1;
  const panel = (x: number, y: number, w: number, h: number) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${paint(c.surface, '#ffffff')}" fill-opacity="${surfaceOpacity}"/>` +
    `<rect x="${x + 14}" y="${y + 16}" width="${Math.min(w - 28, 90)}" height="8" rx="4" fill="${c.primary}" fill-opacity="0.8"/>` +
    `<rect x="${x + 14}" y="${y + 32}" width="${w - 40}" height="6" rx="3" fill="${c.muted}" fill-opacity="0.45"/>` +
    `<rect x="${x + 14}" y="${y + 44}" width="${w - 70}" height="6" rx="3" fill="${c.muted}" fill-opacity="0.35"/>`;
  switch (theme.layout.type) {
    case 'bento':
      return (
        panel(20, top, 154, 130) +
        panel(186, top, 154, 60) +
        panel(186, top + 70, 154, 60) +
        panel(20, top + 140, 320, 90)
      );
    case 'split':
      return panel(20, top, 150, 230) + panel(180, top, 160, 110) + panel(180, top + 120, 160, 110);
    case 'link-list':
      return [0, 1, 2, 3, 4]
        .map((i) =>
          button(
            theme,
            30,
            top + i * 46,
            300,
            36,
            ['Website', 'Services', 'Gallery', 'Pay by UPI', 'Share'][i]!,
          ),
        )
        .join('');
    case 'tabs':
      return (
        ['About', 'Services', 'Contact']
          .map(
            (t, i) =>
              `<text x="${60 + i * 110}" y="${top + 12}" font-size="12" text-anchor="middle" font-family="${esc(theme.tokens.fonts.body)}, sans-serif" fill="${i === 0 ? c.primary : c.muted}" font-weight="${i === 0 ? 700 : 400}">${t}</text>`,
          )
          .join('') +
        `<rect x="25" y="${top + 20}" width="70" height="3" rx="1.5" fill="${c.primary}"/>` +
        panel(20, top + 34, 320, 90) +
        panel(20, top + 134, 320, 90)
      );
    case 'cube':
      return (
        `<polygon points="180,${top} 310,${top + 60} 180,${top + 120} 50,${top + 60}" fill="${c.primary}" fill-opacity="0.9"/>` +
        `<polygon points="50,${top + 60} 180,${top + 120} 180,${top + 240} 50,${top + 180}" fill="${c.secondary}"/>` +
        `<polygon points="310,${top + 60} 180,${top + 120} 180,${top + 240} 310,${top + 180}" fill="${paint(c.surface, '#ffffff')}"/>`
      );
    case 'story':
      return panel(20, top, 320, 120) + panel(20, top + 130, 320, 100);
    default:
      return panel(20, top, 320, 100) + panel(20, top + 110, 320, 120);
  }
}

/** A phone-sized preview of the theme with sample text. */
export function themePreviewSvg(
  theme: CardTheme,
  sample: { name: string; designation: string },
): string {
  const c = theme.tokens.colors;
  const t = theme.tokens;
  const bg = theme.background;
  const defs: string[] = [];
  let background = `<rect width="${W}" height="${H}" fill="${paint(bg.color, c.background)}"/>`;
  const gradientStops = (colors: string[], id: string) => {
    defs.push(
      `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${colors
        .map(
          (col, i) =>
            `<stop offset="${(i / Math.max(colors.length - 1, 1)) * 100}%" stop-color="${col}"/>`,
        )
        .join('')}</linearGradient>`,
    );
    return `url(#${id})`;
  };
  if (bg.type === 'gradient' || bg.type === 'animated-gradient') {
    const colors = bg.colors ?? gradientColors(bg.gradient);
    if (colors.length >= 2)
      background = `<rect width="${W}" height="${H}" fill="${gradientStops(colors, 'bg')}"/>`;
  } else if (bg.type === 'pattern' || bg.type === 'particles') {
    const [base, dot] = bg.colors ?? [c.background, c.muted];
    defs.push(
      `<pattern id="pat" width="18" height="18" patternUnits="userSpaceOnUse">${
        bg.pattern === 'grid' || bg.pattern === 'circuit'
          ? `<path d="M18 0H0V18" fill="none" stroke="${dot}" stroke-width="1"/>`
          : `<circle cx="9" cy="9" r="${bg.type === 'particles' ? 1.6 : 1.2}" fill="${dot}"/>`
      }</pattern>`,
    );
    background = `<rect width="${W}" height="${H}" fill="${base}"/><rect width="${W}" height="${H}" fill="url(#pat)"/>`;
  }

  const bannerHeights = { none: 0, small: 90, medium: 140, large: 190 };
  const banner = bannerHeights[theme.header.bannerHeight];
  let cover = '';
  if (banner > 0 && theme.header.cover.type !== 'none') {
    const value = theme.header.cover.type === 'gradient' ? theme.header.cover.value : undefined;
    const colors = gradientColors(value);
    const fill =
      colors.length >= 2
        ? gradientStops(colors, 'cover')
        : gradientStops([c.primary, c.secondary], 'cover');
    cover = `<rect width="${W}" height="${banner}" fill="${fill}"/>`;
    if (theme.header.overlay.opacity > 0) {
      cover += `<rect width="${W}" height="${banner}" fill="${theme.header.overlay.color}" fill-opacity="${theme.header.overlay.opacity}"/>`;
    }
  }
  const centered = theme.header.align === 'center';
  const avatarY = banner > 0 ? banner : 90;
  const avatarX = centered ? W / 2 : 70;
  const nameY = avatarY + 68;
  const anchor = centered ? 'middle' : 'start';
  const textX = centered ? W / 2 : 30;
  const three =
    theme.three !== null
      ? `<g transform="translate(${W - 70} 18) rotate(-12)"><rect width="52" height="32" rx="5" fill="${theme.three.color ?? c.primary}" stroke="${c.accent}" stroke-width="1.5"/><text x="26" y="21" font-size="12" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="#ffffff">3D</text></g>`
      : '';
  const buttons = ['Call', 'WhatsApp', 'Email', 'Map']
    .map((label, i) => button(theme, 20 + i * 82, nameY + 44, 74, 30, label))
    .join('');
  const story =
    theme.layout.type === 'story'
      ? [0, 1, 2, 3]
          .map(
            (i) =>
              `<rect x="${20 + i * 82}" y="10" width="74" height="3" rx="1.5" fill="#ffffff" fill-opacity="${i === 0 ? 0.95 : 0.4}"/>`,
          )
          .join('')
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>${defs.join('')}<clipPath id="frame"><rect width="${W}" height="${H}" rx="28"/></clipPath></defs>
<g clip-path="url(#frame)">
${background}
${cover}
${story}
${avatar(theme.header.avatarShape, avatarX, avatarY, 42, c.accent)}
<text x="${textX}" y="${nameY}" font-size="${Math.min(t.fontSizes.heading, 26)}" text-anchor="${anchor}" font-family="${esc(t.fonts.heading)}, serif" font-weight="700" fill="${c.text}">${esc(sample.name)}</text>
<text x="${textX}" y="${nameY + 22}" font-size="13" text-anchor="${anchor}" font-family="${esc(t.fonts.body)}, sans-serif" fill="${c.muted}">${esc(sample.designation)}</text>
${theme.layout.type === 'link-list' ? '' : buttons}
${panels(theme, nameY + (theme.layout.type === 'link-list' ? 44 : 92))}
${three}
</g>
</svg>`;
}

/** A coloured placeholder for demo photos, logos, covers, gallery and product images. */
export function demoAssetSvg(theme: CardTheme, asset: string, label: string): string {
  const c = theme.tokens.colors;
  const square = asset === 'photo' || asset === 'logo';
  const w = square ? 400 : asset === 'cover' ? 1200 : 800;
  const h = square ? 400 : asset === 'cover' ? 500 : 600;
  const index = Number(/\d+/.exec(asset)?.[0] ?? 0);
  const palette = [c.primary, c.secondary, c.accent];
  const from = palette[index % 3]!;
  const to = palette[(index + 1) % 3]!;
  const initials = label
    .split(/\s+/)
    .filter((part) => /^[A-Za-z]/.test(part))
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
  const text = square ? initials : label;
  const size = square ? 150 : asset === 'cover' ? 56 : 44;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
<circle cx="${w * 0.82}" cy="${h * 0.2}" r="${Math.min(w, h) * 0.28}" fill="#ffffff" fill-opacity="0.12"/>
<circle cx="${w * 0.1}" cy="${h * 0.95}" r="${Math.min(w, h) * 0.35}" fill="#000000" fill-opacity="0.08"/>
<text x="${w / 2}" y="${h / 2 + size / 3}" font-size="${size}" text-anchor="middle" font-family="${esc(theme.tokens.fonts.heading)}, sans-serif" font-weight="700" fill="#ffffff" fill-opacity="0.92">${esc(text)}</text>
</svg>`;
}

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cardContentSchema, type CardTheme, type PublicCardView } from '@rnp/shared';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CardRenderer } from '@/components/card/card-renderer';
import { canRender3d } from '@/components/card/card-effects';
import { readableOn } from '@/components/card/theme-style';

vi.mock('qrcode', () => ({ toDataURL: () => Promise.resolve('data:image/png;base64,AAAA') }));

const THEMES = path.resolve(import.meta.dirname, '../../api/src/modules/cards/themes');
const load = (key: string) =>
  JSON.parse(readFileSync(path.join(THEMES, `${key}.json`), 'utf8')) as {
    theme: CardTheme;
    demo: unknown;
  };

function viewFor(theme: CardTheme, demo: unknown): PublicCardView {
  return {
    username: 'asha',
    url: 'https://cards.example/u/asha',
    content: cardContentSchema.parse(demo),
    files: {},
    theme,
    owner: {
      badges: [],
      level: 'GOLD',
      points: 420,
      verified: true,
      rating: { count: 1, average: 5 },
      testimonials: [{ rating: 5, text: 'Very helpful.', author: 'Ravi' }],
    },
    demo: true,
  };
}

async function renderTheme(key: string, change?: (t: CardTheme) => void) {
  const { theme, demo } = load(key);
  const copy = structuredClone(theme);
  change?.(copy);
  const result = render(<CardRenderer view={viewFor(copy, demo)} interactive={false} />);
  // Let lazy QR codes settle.
  await act(async () => undefined);
  return result;
}

describe('card renderer', () => {
  it.each(readdirSync(THEMES).map((f) => f.replace(/\.json$/, '')))(
    'draws the %s theme with its demo content',
    async (key) => {
      const { container } = await renderTheme(key);
      const root = container.querySelector('.crd')!;
      expect(root).toHaveAttribute('data-theme-id', key);
      expect(root).not.toHaveAttribute('data-invalid-theme');
      expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0);
    },
  );

  it('applies theme tokens as CSS variables and attributes', async () => {
    const { container } = await renderTheme('classic', (t) => {
      t.tokens.colors.primary = '#123456';
      t.tokens.buttonStyle = 'pill';
      t.header.avatarShape = 'hex';
    });
    const root = container.querySelector<HTMLElement>('.crd')!;
    expect(root.style.getPropertyValue('--crd-primary')).toBe('#123456');
    expect(root).toHaveAttribute('data-button', 'pill');
    expect(root).toHaveAttribute('data-avatar', 'hex');
  });

  it('follows the section order and hides hidden or empty sections', async () => {
    const { container } = await renderTheme('classic', (t) => {
      t.layout.type = 'stacked';
      t.layout.sections = [
        { id: 'header', visible: true },
        { id: 'qr', visible: true },
        { id: 'about', visible: true },
        { id: 'services', visible: false },
      ];
    });
    const ids = [...container.querySelectorAll('[data-section]')].map((s) =>
      s.getAttribute('data-section'),
    );
    expect(ids).toEqual(['header', 'qr', 'about']);
  });

  it('falls back to a safe theme when the stored theme is invalid', async () => {
    const { container } = await renderTheme('classic', (t) => {
      t.tokens.colors.primary = 'red;background:url(javascript:alert(1))';
    });
    const root = container.querySelector<HTMLElement>('.crd')!;
    expect(root).toHaveAttribute('data-invalid-theme', 'true');
    expect(root.style.getPropertyValue('--crd-primary')).toBe('#1d4ed8');
  });

  it('scopes custom CSS to the card', async () => {
    const { container } = await renderTheme('classic', (t) => {
      t.custom = { css: 'body{color:red} .crd-name{letter-spacing:2px}' };
    });
    const css = container.querySelector('style')!.textContent!;
    const scope = [...container.querySelector('.crd')!.classList].find((c) => c !== 'crd')!;
    expect(css).toContain(`.${scope}{color:red}`);
    expect(css).toContain(`.${scope} .crd-name{letter-spacing:2px}`);
  });

  it('switches tabs in the tabs layout', async () => {
    await renderTheme('classic', (t) => {
      t.layout.type = 'tabs';
    });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBeGreaterThan(1);
    await userEvent.click(tabs[tabs.length - 1]!);
    expect(tabs[tabs.length - 1]).toHaveAttribute('aria-selected', 'true');
  });

  it('does not send leads from demo cards', async () => {
    await renderTheme('classic', (t) => {
      t.layout.type = 'stacked';
      t.layout.sections = [
        { id: 'header', visible: true },
        { id: 'leadForm', visible: true },
      ];
    });
    expect(screen.getByText(/messages and bookings are not sent/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });
});

describe('3D fallback', () => {
  it('skips WebGL with reduced motion, on weak devices and without WebGL', () => {
    expect(canRender3d(true)).toBe(false);
    // jsdom has no WebGL.
    expect(canRender3d(false)).toBe(false);
  });

  it('draws 3D themes without a scene when WebGL is missing', async () => {
    const { container } = await renderTheme('3d-logo-showcase');
    expect(container.querySelector('.crd-scene')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0);
  });
});

describe('colour helpers', () => {
  it('picks readable text on a colour', () => {
    expect(readableOn('#ffffff')).toBe('#111111');
    expect(readableOn('#0b1f44')).toBe('#ffffff');
  });
});

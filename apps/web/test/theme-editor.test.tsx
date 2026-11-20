import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CardTheme } from '@rnp/shared';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeEditor } from '@/components/card/editor/theme-editor';
import { useHistory } from '@/components/card/editor/use-history';

const THEMES = path.resolve(import.meta.dirname, '../../api/src/modules/cards/themes');
const load = (key: string) =>
  (JSON.parse(readFileSync(path.join(THEMES, `${key}.json`), 'utf8')) as { theme: CardTheme })
    .theme;

function Harness({
  initial,
  pro,
  onValue,
}: {
  initial: CardTheme;
  pro: boolean;
  onValue: (t: CardTheme) => void;
}) {
  const [theme, setTheme] = useState(initial);
  return (
    <ThemeEditor
      theme={theme}
      mode="member"
      pro={pro}
      onChange={(t) => {
        setTheme(t);
        onValue(t);
      }}
    />
  );
}

describe('theme editor', () => {
  it('marks Pro sections for free members only', () => {
    const { unmount } = render(
      <Harness initial={load('classic')} pro={false} onValue={() => undefined} />,
    );
    expect(screen.getAllByText('Pro').length).toBeGreaterThan(3);
    expect(screen.getByText(/Publishing them needs the Pro plan/)).toBeInTheDocument();
    unmount();
    render(<Harness initial={load('classic')} pro onValue={() => undefined} />);
    expect(screen.queryByText('Pro')).toBeNull();
  });

  it('applies a ready palette and changes colours', async () => {
    const onValue = vi.fn();
    render(<Harness initial={load('classic')} pro={false} onValue={onValue} />);
    await userEvent.click(screen.getByRole('button', { name: /Saffron/ }));
    expect(onValue.mock.lastCall![0].tokens.colors.primary).toBe('#e8590c');
    fireEvent.change(screen.getByRole('textbox', { name: 'Main colour' }), {
      target: { value: '#123456' },
    });
    expect(onValue.mock.lastCall![0].tokens.colors.primary).toBe('#123456');
  });

  it('reorders and hides sections but always keeps the header', async () => {
    const onValue = vi.fn();
    const initial = load('classic');
    render(<Harness initial={initial} pro onValue={onValue} />);
    const list = screen.getByRole('list', { name: 'Sections in order' });
    const second = initial.layout.sections[1]!.id;
    const third = initial.layout.sections[2]!.id;
    const items = within(list).getAllByRole('listitem');
    await userEvent.click(within(items[2]!).getByRole('button', { name: /up$/ }));
    const order = (onValue.mock.lastCall![0] as CardTheme).layout.sections.map((s) => s.id);
    expect(order.slice(1, 3)).toEqual([third, second]);
    const header = within(list).getAllByRole('listitem')[0]!;
    expect(within(header).getByRole('button', { name: 'Hide Profile' })).toBeDisabled();
    await userEvent.click(
      within(within(list).getAllByRole('listitem')[1]!).getByRole('button', { name: /^Hide/ }),
    );
    expect((onValue.mock.lastCall![0] as CardTheme).layout.sections[1]!.visible).toBe(false);
  });

  it('shows 3D settings on 3D themes', () => {
    render(<Harness initial={load('3d-logo-showcase')} pro onValue={() => undefined} />);
    expect(screen.getByText('3D scene')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Logo depth' })).toBeInTheDocument();
  });
});

describe('undo and redo', () => {
  it('steps back and forward, merging quick changes', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useHistory(1));
    act(() => result.current.set(2));
    vi.advanceTimersByTime(1000);
    act(() => result.current.set(3));
    act(() => result.current.set(4)); // merged with 3
    expect(result.current.value).toBe(4);
    act(() => result.current.undo());
    expect(result.current.value).toBe(2);
    act(() => result.current.undo());
    expect(result.current.value).toBe(1);
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redo());
    expect(result.current.value).toBe(2);
    act(() => result.current.reset(9));
    expect(result.current).toMatchObject({ value: 9, canUndo: false, canRedo: false });
    vi.useRealTimers();
  });
});

import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelloWorldWidget } from '@/components/widgets/hello-world';
import { WIDGETS } from '@/components/widgets/registry';
import { PublicSettingsProvider } from '@/lib/public-settings';

function respond(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Hello World plugin widget', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is registered under the component key from the plugin manifest', () => {
    expect(WIDGETS['hello-world.widget']).toBe(HelloWorldWidget);
  });

  it('shows the greeting from public settings, falling back to Hello', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond({ 'hello-world.greeting': 'Namaste' })),
    );
    render(
      <PublicSettingsProvider>
        <HelloWorldWidget />
      </PublicSettingsProvider>,
    );
    expect(screen.getByText(/^Hello 👋$/)).toBeInTheDocument();
    expect(await screen.findByText(/^Namaste 👋$/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the plugin page' })).toHaveAttribute(
      'href',
      '/hello',
    );
  });
});

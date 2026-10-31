import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from '@/components/sign-in-form';

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('SignInForm', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests a code, then signs in with the 6 digits', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/v1/auth/otp/request')
        return respond(202, { status: 'sent', expiresInSeconds: 600, resendAfterSeconds: 60 });
      if (url === '/v1/auth/otp/verify') {
        const body = JSON.parse(String(init?.body)) as { code: string };
        return body.code === '123456'
          ? respond(200, {
              accessToken: 't',
              tokenType: 'Bearer',
              expiresIn: 900,
              isNewUser: true,
              user: { id: 'u1' },
            })
          : respond(401, {
              code: 'OTP_INVALID',
              message: 'bad',
              details: { attemptsRemaining: 4 },
            });
      }
      return respond(404, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    const onSignedIn = vi.fn();

    render(<SignInForm onSignedIn={onSignedIn} />);
    await user.type(screen.getByLabelText('Email address'), 'asha@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in code' }));

    expect(
      await screen.findByText(/We sent a 6-digit code to asha@example.com/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend code in 60s' })).toBeDisabled();

    const codeInput = screen.getByLabelText('6-digit sign-in code');
    await user.type(codeInput, '999999');
    expect(await screen.findByText('That code is not right. 4 attempts left.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('6-digit sign-in code'), '12-34 56');
    await waitFor(() =>
      expect(onSignedIn).toHaveBeenCalledWith(expect.objectContaining({ isNewUser: true })),
    );
  });

  it('moves to the code step when a code was sent moments ago', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        respond(429, { code: 'OTP_COOLDOWN', message: 'wait', details: { retryAfterSeconds: 42 } }),
      ),
    );
    render(<SignInForm onSignedIn={vi.fn()} />);
    await user.type(screen.getByLabelText('Email address'), 'asha@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in code' }));
    expect(await screen.findByText(/A code was already sent/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend code in 42s' })).toBeDisabled();
  });

  it('explains closed registration', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/request')
          ? respond(202, { status: 'sent', expiresInSeconds: 600, resendAfterSeconds: 60 })
          : respond(403, { code: 'REGISTRATION_DISABLED', message: 'closed' }),
      ),
    );
    render(<SignInForm onSignedIn={vi.fn()} />);
    await user.type(screen.getByLabelText('Email address'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in code' }));
    await user.type(await screen.findByLabelText('6-digit sign-in code'), '123456');
    expect(await screen.findByRole('alert')).toHaveTextContent('New registrations are closed');
  });
});

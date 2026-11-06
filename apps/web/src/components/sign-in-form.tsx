'use client';

import { OTP_CODE_LENGTH } from '@rnp/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { OtpInput } from './otp-input';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { api, ApiRequestError } from '@/lib/api-client';
import type { VerifyResponse } from '@/lib/types';

interface RequestResponse {
  status: 'sent';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

function messageFor(error: unknown): string {
  if (!(error instanceof ApiRequestError))
    return 'Could not reach the server. Check your connection and try again.';
  switch (error.code) {
    case 'OTP_INVALID': {
      const left = error.details?.attemptsRemaining;
      return typeof left === 'number'
        ? `That code is not right. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`
        : 'That code is invalid or has expired. Request a new one.';
    }
    case 'OTP_TOO_MANY_ATTEMPTS':
      return 'Too many wrong attempts. Request a new code.';
    case 'OTP_RATE_LIMITED':
    case 'RATE_LIMITED':
      return 'Too many codes requested. Try again in an hour.';
    case 'ACCOUNT_BLOCKED':
      return 'This account is blocked. Contact support.';
    case 'REGISTRATION_DISABLED':
      return 'New registrations are closed. Ask an administrator to create your account.';
    case 'BAD_REQUEST':
    case 'EMAIL_INVALID':
      return 'Enter a valid email address.';
    default:
      return error.message;
  }
}

export function SignInForm({
  onSignedIn,
}: {
  onSignedIn: (result: VerifyResponse) => void | Promise<void>;
}) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function requestCode() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<RequestResponse>(
        '/v1/auth/otp/request',
        { email },
        { auth: false },
      );
      setStep('code');
      setCode('');
      setResendIn(res.resendAfterSeconds);
      setNotice(
        `We sent a ${OTP_CODE_LENGTH}-digit code to ${email.trim().toLowerCase()}. It expires in ${Math.round(res.expiresInSeconds / 60)} minutes.`,
      );
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'OTP_COOLDOWN') {
        // A code was sent moments ago; it is still valid.
        setStep('code');
        setResendIn(Number(err.details?.retryAfterSeconds ?? 30));
        setNotice(`A code was already sent to ${email.trim().toLowerCase()}. Enter it below.`);
      } else {
        setError(messageFor(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function verify(value: string) {
    if (value.length !== OTP_CODE_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<VerifyResponse>(
        '/v1/auth/otp/verify',
        { email, code: value },
        { auth: false },
      );
      await onSignedIn(result);
    } catch (err) {
      setError(messageFor(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  function onSubmitEmail(event: FormEvent) {
    event.preventDefault();
    void requestCode();
  }

  function onSubmitCode(event: FormEvent) {
    event.preventDefault();
    void verify(code);
  }

  if (step === 'email') {
    return (
      <form onSubmit={onSubmitEmail} className="space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="email">Email address</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
          />
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !email.includes('@')}>
          {busy ? 'Sending code…' : 'Email me a sign-in code'}
        </Button>
        <p className="text-sm text-muted">New here? The same code creates your account.</p>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmitCode} className="space-y-5">
      {notice ? <p className="text-[15px]">{notice}</p> : null}
      <OtpInput
        value={code}
        onChange={setCode}
        length={OTP_CODE_LENGTH}
        onComplete={(value) => void verify(value)}
        disabled={busy}
        invalid={Boolean(error)}
        autoFocus
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={busy || code.length !== OTP_CODE_LENGTH}
      >
        {busy ? 'Checking…' : 'Sign in'}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Button
          variant="link"
          size="sm"
          disabled={busy || resendIn > 0}
          onClick={() => void requestCode()}
        >
          {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        </Button>
        <Button
          variant="link"
          size="sm"
          onClick={() => {
            setStep('email');
            setError(null);
            setNotice(null);
          }}
        >
          Use a different email
        </Button>
      </div>
    </form>
  );
}

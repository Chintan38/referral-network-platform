'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef } from 'react';
import { SignInForm } from '@/components/sign-in-form';
import { useAuth } from '@/lib/auth';
import { readPendingClaim } from '@/lib/magic-claim';
import { usePublicSettings } from '@/lib/public-settings';
import type { VerifyResponse } from '@/lib/types';

/** Only same-site paths are accepted as a redirect target. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard';
}

function LoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { status, completeSignIn } = useAuth();
  const settings = usePublicSettings();
  const next = safeNext(params.get('next'));
  // Set while the form finishes a sign-in, so the "already signed in" redirect does not race it.
  const signingIn = useRef(false);

  useEffect(() => {
    if (status === 'authenticated' && !signingIn.current) router.replace(next);
  }, [status, next, router]);

  async function onSignedIn(result: VerifyResponse) {
    signingIn.current = true;
    await completeSignIn(result);
    // A Magic Ask search made before signing in is turned into an ask first.
    if (readPendingClaim()) {
      router.replace('/my-asks/claim');
      return;
    }
    router.replace(
      result.isNewUser || !result.user.profile?.fullName
        ? `/settings/profile?welcome=1${next === '/dashboard' ? '' : `&next=${encodeURIComponent(next)}`}`
        : next,
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <Link href="/" className="mb-10 text-lg font-semibold">
        {settings['platform.name']}
      </Link>
      <h1 className="text-[28px] font-semibold">Sign in</h1>
      <p className="mb-8 mt-1 text-muted">We will email you a 6-digit code. No password needed.</p>
      <SignInForm onSignedIn={onSignedIn} />
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}

'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
import { PublicSettingsProvider } from '@/lib/public-settings';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <PublicSettingsProvider>
      <AuthProvider>{children}</AuthProvider>
    </PublicSettingsProvider>
  );
}

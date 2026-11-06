'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api-client';

export interface PublicSettings {
  'platform.name': string;
  'platform.brand_color': string;
  'platform.support_email': string;
  'platform.default_locale': string;
  'platform.default_timezone': string;
  'auth.registration_enabled': boolean;
  /** Present only while the Hello World plugin is enabled. */
  'hello-world.greeting'?: string;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  'platform.name': 'Referral Network Platform',
  'platform.brand_color': '#155e63',
  'platform.support_email': 'support@example.com',
  'platform.default_locale': 'en',
  'platform.default_timezone': 'Asia/Kolkata',
  'auth.registration_enabled': true,
};

const PublicSettingsContext = createContext<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);

/** Loads branding and public flags from GET /v1/settings/public and applies the brand colour. */
export function PublicSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Partial<PublicSettings>>('/v1/settings/public', undefined, { auth: false })
      .then((values) => {
        if (!cancelled) setSettings((current) => ({ ...current, ...values }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const color = settings['platform.brand_color'];
    if (/^#[0-9a-fA-F]{6}$/.test(color))
      document.documentElement.style.setProperty('--brand', color);
  }, [settings]);

  return (
    <PublicSettingsContext.Provider value={settings}>{children}</PublicSettingsContext.Provider>
  );
}

export function usePublicSettings(): PublicSettings {
  return useContext(PublicSettingsContext);
}

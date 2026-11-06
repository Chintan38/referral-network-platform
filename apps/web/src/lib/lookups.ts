'use client';

import type { MasterLookups } from '@rnp/shared';
import { useEffect, useState } from 'react';
import { api } from './api-client';

let cache: Promise<MasterLookups> | null = null;

/** Departments, seniority levels, industries, cities and business categories. Loaded once. */
export function loadLookups(): Promise<MasterLookups> {
  cache ??= api
    .get<MasterLookups>('/v1/master/lookups', undefined, { auth: false })
    .catch((error: unknown) => {
      cache = null;
      throw error;
    });
  return cache;
}

/** Drops the cached lists so the next page loads them again (after an admin adds an entry). */
export function forgetLookups(): void {
  cache = null;
}

export function useLookups(): { lookups: MasterLookups | null; failed: boolean } {
  const [state, setState] = useState<{ lookups: MasterLookups | null; failed: boolean }>({
    lookups: null,
    failed: false,
  });
  useEffect(() => {
    let cancelled = false;
    loadLookups().then(
      (lookups) => {
        if (!cancelled) setState({ lookups, failed: false });
      },
      () => {
        if (!cancelled) setState({ lookups: null, failed: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

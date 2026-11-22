'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui/button';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

/** Downloads a CSV or PDF from an authenticated endpoint (plain links lack the token). */
export function DownloadButton({
  path,
  query,
  label,
  filename,
  variant = 'outline',
}: {
  path: string;
  query?: Record<string, string | number | undefined>;
  label: string;
  filename?: string;
  variant?: 'outline' | 'ghost' | 'default';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2" data-print-hide>
      <Button
        size="sm"
        variant={variant}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api.download(path, query, filename);
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Download aria-hidden="true" /> {busy ? 'Preparing…' : label}
      </Button>
      {error ? (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}

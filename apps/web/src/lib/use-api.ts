'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from './api-client';

interface ApiState<T> {
  data: T | null;
  error: ApiRequestError | null;
  loading: boolean;
  /** Loads again with the same inputs. */
  reload: () => Promise<void>;
}

function toApiError(error: unknown): ApiRequestError {
  return error instanceof ApiRequestError
    ? error
    : new ApiRequestError(0, 'NETWORK_ERROR', 'Could not reach the server');
}

/**
 * Runs `load` on mount and whenever one of `inputs` (primitive values) changes.
 * Earlier responses that arrive late are ignored.
 */
export function useApi<T>(
  load: () => Promise<T>,
  inputs: ReadonlyArray<string | number | boolean | null | undefined>,
): ApiState<T> {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const [version, setVersion] = useState(0);
  const requestKey = `${JSON.stringify(inputs)}#${version}`;
  const [result, setResult] = useState<{
    key: string;
    data: T | null;
    error: ApiRequestError | null;
  }>({
    key: '',
    data: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    loadRef.current().then(
      (data) => {
        if (!cancelled) setResult({ key: requestKey, data, error: null });
      },
      (error: unknown) => {
        if (!cancelled)
          setResult((previous) => ({
            key: requestKey,
            data: previous.data,
            error: toApiError(error),
          }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const reload = useCallback(async () => {
    setVersion((v) => v + 1);
  }, []);

  return { data: result.data, error: result.error, loading: result.key !== requestKey, reload };
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const errors = error.details?.errors;
    if (Array.isArray(errors) && errors.length > 0) return errors.join('. ');
    return error.message;
  }
  return 'Something went wrong. Try again.';
}

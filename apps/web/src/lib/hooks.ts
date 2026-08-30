'use client';

/**
 * Data-fetching hooks.
 *
 * Deliberately small — no data library. Every partner request has to carry the
 * active account, and the one thing worth abstracting is making sure a stale
 * response from a previous account can never overwrite a newer one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { useSession, withAccount } from '@/components/session';

export type Resource<T> = {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload(): Promise<void>;
  setData(next: T | null): void;
};

/** Fetches an API path, refetching whenever `path` changes. */
export function useResource<T>(path: string | null, deps: unknown[] = []): Resource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));

  // Guards against an earlier request resolving after a later one.
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    if (!path) {
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (id === requestId.current) setData(result);
    } catch (err) {
      if (id === requestId.current) {
        setError(err instanceof ApiError ? err : new ApiError(0, { code: 'network', message: 'Network error.' }));
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}

/**
 * Same, but scoped to the partner account currently selected in the header.
 * Returns `loading: true` until the session knows which account that is, so a
 * page never briefly renders another account's data.
 */
export function usePartnerResource<T>(path: string | null): Resource<T> & { accountId: string | undefined } {
  const { activeAccount, loading: sessionLoading } = useSession();
  const accountId = activeAccount?.id;

  const resolved = path && accountId ? withAccount(path, accountId) : null;
  const resource = useResource<T>(resolved, [accountId]);

  return {
    ...resource,
    loading: sessionLoading || (Boolean(path) && !accountId) || resource.loading,
    accountId,
  };
}

/** Wraps a mutation with busy + error state, so forms need no boilerplate. */
export function useAction<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
): {
  run(...args: TArgs): Promise<TResult | undefined>;
  busy: boolean;
  error: ApiError | null;
  clearError(): void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const run = useCallback(
    async (...args: TArgs) => {
      setBusy(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (err) {
        setError(err instanceof ApiError ? err : new ApiError(0, { code: 'network', message: 'Something went wrong.' }));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [fn],
  );

  return { run, busy, error, clearError: () => setError(null) };
}

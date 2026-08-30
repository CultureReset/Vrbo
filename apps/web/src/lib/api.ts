/**
 * API access.
 *
 * Two entry points, because server components and browser code reach the API
 * differently:
 *
 *   `serverFetch` runs during SSR. It calls the API's own origin directly and
 *   forwards the incoming session cookie, because a server component has no
 *   ambient credentials.
 *
 *   `api` runs in the browser. It calls the same-origin `/api/*` path, which
 *   Next rewrites to the API service — so the session cookie travels normally
 *   and no CORS or SameSite=None gymnastics are needed.
 */

export const API_ORIGIN = process.env.VRBO_API_ORIGIN ?? 'http://localhost:4000';

export type ApiErrorShape = {
  code: string;
  message: string;
  fields?: Record<string, string>;
  meta?: Record<string, unknown>;
};

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  meta: Record<string, unknown>;

  constructor(status: number, payload: ApiErrorShape) {
    super(payload.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code;
    this.fields = payload.fields ?? {};
    this.meta = payload.meta ?? {};
  }
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : null;

  if (!res.ok) {
    const err = (body as { error?: ApiErrorShape } | null)?.error;
    throw new ApiError(res.status, err ?? { code: 'unknown', message: `Request failed (${res.status}).` });
  }
  return body as T;
}

// ---------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------

type Options = { body?: unknown; signal?: AbortSignal };

async function request<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'include',
    signal: opts.signal,
  });
  return parse<T>(res);
}

export const api = {
  get: <T,>(path: string, opts?: Options) => request<T>('GET', path, opts),
  post: <T,>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T,>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T,>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T,>(path: string) => request<T>('DELETE', path),
};

// ---------------------------------------------------------------------------
// Server components
// ---------------------------------------------------------------------------

/**
 * Fetches during SSR. Returns `null` rather than throwing on 4xx so a page can
 * render its own empty state instead of falling into the error boundary — a
 * missing listing should be a 404 page, not a stack trace.
 */
export async function serverFetch<T>(
  path: string,
  opts: { cookie?: string; revalidate?: number } = {},
): Promise<T | null> {
  try {
    const res = await fetch(`${API_ORIGIN}/api${path}`, {
      headers: opts.cookie ? { cookie: opts.cookie } : undefined,
      // Booking data changes constantly; caching it would show stale prices.
      cache: opts.revalidate === undefined ? 'no-store' : undefined,
      next: opts.revalidate !== undefined ? { revalidate: opts.revalidate } : undefined,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    // The API being down must not take the whole page down with it.
    return null;
  }
}

/** Builds a query string, dropping empty values. */
export function qs(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(','));
    } else {
      search.set(key, String(value));
    }
  }
  const out = search.toString();
  return out ? `?${out}` : '';
}

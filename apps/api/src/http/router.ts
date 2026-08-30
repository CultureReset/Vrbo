/**
 * A small router over `node:http`.
 *
 * No framework: the platform's HTTP surface is thin enough that a pattern
 * matcher, a JSON body reader and an error boundary are the whole job, and
 * keeping it dependency-free means the API has no supply chain to audit.
 *
 * Handlers return plain values. Returning an object serialises it as JSON with
 * a 200; returning `undefined` sends a 204; throwing an `AppError` produces
 * the documented error envelope with the right status.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { User } from '@vrbo/shared/types';
import { AppError, isAppError, notFound } from '@vrbo/shared/errors';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RequestContext = {
  req: IncomingMessage;
  res: ServerResponse;
  method: Method;
  path: string;
  /** Path parameters, e.g. `/properties/:id` -> `{ id }`. */
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parsed JSON body, or `{}` for bodies that were empty or not JSON. */
  body: Record<string, unknown>;
  /** Populated when a valid session cookie or bearer token was presented. */
  user: User | null;
  sessionToken: string | null;
  ip: string;
  /** Set a response header before the handler returns. */
  setHeader(name: string, value: string): void;
  setCookie(name: string, value: string, opts?: CookieOptions): void;
  clearCookie(name: string): void;
};

export type CookieOptions = {
  maxAge?: number;
  httpOnly?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  secure?: boolean;
  path?: string;
};

export type Handler = (ctx: RequestContext) => unknown | Promise<unknown>;

/**
 * Returned by a handler that needs control over the status or content type.
 *
 * Written with explicit field assignment rather than TypeScript parameter
 * properties: Node's strip-only loader erases types without executing them, so
 * `constructor(readonly x: T)` would leave the field unassigned at runtime.
 */
export class RawResponse {
  readonly status: number;
  readonly body: string | Buffer;
  readonly headers: Record<string, string>;

  constructor(status: number, body: string | Buffer, headers: Record<string, string> = {}) {
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

export function raw(status: number, body: string | Buffer, headers: Record<string, string> = {}) {
  return new RawResponse(status, body, headers);
}

export function created(body: unknown) {
  return new RawResponse(201, JSON.stringify(body), { 'content-type': 'application/json; charset=utf-8' });
}

type Route = { method: Method; segments: string[]; handler: Handler };

export class Router {
  private readonly routes: Route[] = [];

  add(method: Method, pattern: string, handler: Handler): this {
    this.routes.push({ method, segments: split(pattern), handler });
    return this;
  }

  get(p: string, h: Handler) {
    return this.add('GET', p, h);
  }
  post(p: string, h: Handler) {
    return this.add('POST', p, h);
  }
  put(p: string, h: Handler) {
    return this.add('PUT', p, h);
  }
  patch(p: string, h: Handler) {
    return this.add('PATCH', p, h);
  }
  delete(p: string, h: Handler) {
    return this.add('DELETE', p, h);
  }

  /** Merges another router's routes, optionally under a prefix. */
  use(other: Router, prefix = ''): this {
    for (const route of other.routes) {
      this.routes.push({
        method: route.method,
        segments: [...split(prefix), ...route.segments],
        handler: route.handler,
      });
    }
    return this;
  }

  match(method: Method, path: string): { handler: Handler; params: Record<string, string> } | null {
    const segments = split(path);
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const params = matchSegments(route.segments, segments);
      if (params) return { handler: route.handler, params };
    }
    return null;
  }

  /** Every registered route — powers the self-documenting index endpoint. */
  list(): { method: Method; path: string }[] {
    return this.routes.map((r) => ({ method: r.method, path: `/${r.segments.join('/')}` }));
  }
}

function split(path: string): string[] {
  return path.split('/').filter(Boolean);
}

function matchSegments(pattern: string[], actual: string[]): Record<string, string> | null {
  // A trailing '*' captures the remainder, used by the static file handler.
  const wildcard = pattern[pattern.length - 1] === '*';
  if (!wildcard && pattern.length !== actual.length) return null;
  if (wildcard && actual.length < pattern.length - 1) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i];
    if (p === '*') {
      params['*'] = actual.slice(i).join('/');
      return params;
    }
    if (p.startsWith(':')) {
      params[p.slice(1)] = decodeURIComponent(actual[i]);
      continue;
    }
    if (p !== actual[i]) return null;
  }
  return params;
}

// ---------------------------------------------------------------------------
// Body parsing
// ---------------------------------------------------------------------------

/** 1 MB — generous for JSON, small enough that a bad actor cannot exhaust us. */
const MAX_BODY_BYTES = 1_048_576;

export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const method = req.method ?? 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'DELETE') return {};

  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new AppError('payload_too_large', 'Request body is too large.', 413);
    chunks.push(chunk as Buffer);
  }

  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};

  const contentType = String(req.headers['content-type'] ?? '');
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text));
  }

  try {
    const parsed = JSON.parse(text) as unknown;
    // Arrays and scalars are wrapped so handlers can always destructure.
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { value: parsed };
  } catch {
    throw new AppError('invalid_json', 'Request body is not valid JSON.', 400);
  }
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name) out[name] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

export function serializeCookie(name: string, value: string, opts: CookieOptions = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path ?? '/'}`);
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${opts.sameSite ?? 'Lax'}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

// ---------------------------------------------------------------------------
// Error translation
// ---------------------------------------------------------------------------

/**
 * Turns anything thrown into a response. Known `AppError`s keep their message
 * and status; anything else is a bug, so it is logged in full and reported as
 * a bare 500 rather than leaking internals to the caller.
 */
export function toErrorResponse(err: unknown): RawResponse {
  if (isAppError(err)) {
    return raw(err.status, JSON.stringify(err.toJSON()), {
      'content-type': 'application/json; charset=utf-8',
    });
  }

  console.error('[api] unhandled error:', err);
  return raw(
    500,
    JSON.stringify({ error: { code: 'internal_error', message: 'Something went wrong on our end.' } }),
    { 'content-type': 'application/json; charset=utf-8' },
  );
}

export { notFound };

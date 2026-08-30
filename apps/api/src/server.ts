#!/usr/bin/env node
/**
 * API server.
 *
 * `node apps/api/src/server.ts` — no build step, no framework.
 * Importing `@vrbo/core` installs the default commercial modules.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import '@vrbo/core';
import { configurePaymentProviderFromEnv, getPaymentProvider } from '@vrbo/core';
import { closeDatabase, databasePath, db } from '@vrbo/db/client';
import { appliedMigrations, loadMigrations } from '@vrbo/db/migrate';
import { users as userRepo } from '@vrbo/db/repositories';
import {
  RawResponse,
  Router,
  parseCookies,
  readBody,
  serializeCookie,
  toErrorResponse,
  type CookieOptions,
  type Method,
  type RequestContext,
} from './http/router.ts';
import { resolveUser, tokenFrom } from './http/auth.ts';
import { authRoutes } from './routes/auth.ts';
import { publicRoutes } from './routes/public.ts';
import { travelerRoutes } from './routes/traveler.ts';
import { partnerRoutes } from './routes/partner.ts';
import { adminRoutes } from './routes/admin.ts';
import { housekeepingRoutes } from './routes/housekeeping.ts';
import { webhookRoutes } from './routes/webhooks.ts';

const PORT = Number(process.env.PORT ?? 4000);
const HOST = process.env.HOST ?? '0.0.0.0';

/**
 * Browser origins allowed to send credentialed requests. The web app runs on
 * a different port in development, so it must be listed explicitly — `*` is
 * not permitted alongside `credentials: include`.
 */
const ALLOWED_ORIGINS = new Set(
  (process.env.VRBO_ALLOWED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

// ---------------------------------------------------------------------------

export const router = new Router();

router.use(authRoutes, '/api/auth');
router.use(publicRoutes, '/api');
router.use(travelerRoutes, '/api');
router.use(partnerRoutes, '/api/partner');
router.use(housekeepingRoutes, '/api/partner');
router.use(webhookRoutes, '/api/webhooks');
router.use(adminRoutes, '/api/admin');

router.get('/api/health', () => {
  const applied = appliedMigrations(db());
  const all = loadMigrations();
  return {
    status: 'ok',
    database: databasePath(),
    migrations: { applied: applied.size, total: all.length },
    uptimeSeconds: Math.round(process.uptime()),
  };
});

/** Self-documenting index — every route the server knows about. */
router.get('/api', () => ({
  name: 'Vrbo replica API',
  version: '1.0.0',
  routes: router
    .list()
    .filter((r) => r.path.startsWith('/api'))
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method)),
}));

// ---------------------------------------------------------------------------

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const started = Date.now();
  const origin = req.headers.origin;
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const method = (req.method ?? 'GET').toUpperCase() as Method;

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('vary', 'Origin');
  }

  if (method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type, authorization');
    res.setHeader('access-control-max-age', '86400');
    res.writeHead(204).end();
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const setCookies: string[] = [];

  const ctx: RequestContext = {
    req,
    res,
    method,
    path: url.pathname,
    params: {},
    query: url.searchParams,
    body: {},
    user: null,
    sessionToken: tokenFrom(cookies, req.headers.authorization),
    ip: String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim(),
    setHeader: (name, value) => res.setHeader(name, value),
    setCookie: (name, value, opts: CookieOptions = {}) => setCookies.push(serializeCookie(name, value, opts)),
    clearCookie: (name) => setCookies.push(serializeCookie(name, '', { maxAge: 0 })),
  };

  let result: RawResponse;

  try {
    ctx.user = resolveUser(ctx.sessionToken);
    ctx.body = await readBody(req);

    const match = router.match(method, url.pathname);
    if (!match) {
      result = new RawResponse(
        404,
        JSON.stringify({ error: { code: 'not_found', message: `No route for ${method} ${url.pathname}` } }),
        { 'content-type': 'application/json; charset=utf-8' },
      );
    } else {
      ctx.params = match.params;
      const value = await match.handler(ctx);

      result =
        value instanceof RawResponse
          ? value
          : value === undefined
            ? new RawResponse(204, '')
            : new RawResponse(200, JSON.stringify(value), {
                'content-type': 'application/json; charset=utf-8',
              });
    }
  } catch (err) {
    result = toErrorResponse(err);
  }

  for (const [name, value] of Object.entries(result.headers)) res.setHeader(name, value);
  if (setCookies.length > 0) res.setHeader('set-cookie', setCookies);
  res.writeHead(result.status);
  res.end(result.body);

  if (process.env.VRBO_QUIET !== '1') {
    const ms = Date.now() - started;
    console.log(`${method.padEnd(6)} ${result.status} ${url.pathname}${url.search} ${ms}ms`);
  }
}

// ---------------------------------------------------------------------------

export function createApiServer() {
  return createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('[api] fatal:', err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'internal_error', message: 'Something went wrong.' } }));
    });
  });
}

/** True when this file was executed directly rather than imported by a test. */
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const applied = appliedMigrations(db());
  if (applied.size === 0) {
    console.error('No migrations applied. Run `npm run db:reset` first.');
    process.exit(1);
  }

  // Installs Stripe when STRIPE_SECRET_KEY is set, otherwise the simulator.
  configurePaymentProviderFromEnv();

  // Housekeeping that would otherwise accumulate forever.
  userRepo.purgeExpiredSessions(db());

  const server = createApiServer();
  server.listen(PORT, HOST, () => {
    console.log(`Vrbo replica API listening on http://${HOST}:${PORT}`);
    console.log(`Database: ${databasePath()}`);
    console.log(`Routes:   http://localhost:${PORT}/api`);
    const provider = getPaymentProvider();
    console.log(`Payments: ${provider.name}${provider.live ? '' : ' (simulated — no card is charged)'}`);
  });

  const shutdown = () => {
    console.log('\nShutting down…');
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
    // Do not hang forever on a stuck keep-alive connection.
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

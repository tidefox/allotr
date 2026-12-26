import { describe, expect, it } from 'vitest';
import { createTestApp, testConfig } from '../testing/app.ts';
import { createTestDatabase } from '../testing/database.ts';

// Guards are mounted on wildcard paths, so a change in how the router matches
// them would silently leave routes open. These walk the registered routes.

const app = createTestApp(createTestDatabase());

// Everything else needs a session.
const publicRoutes = new Set([
  'GET /healthz',
  'GET /readyz',
  'GET /openapi.json',
  'GET /v1/onboarding',
  'POST /v1/onboarding',
  'GET /v1/invites/:token',
  'POST /v1/invites/:token/accept',
  'GET /v1/auth/*',
  'POST /v1/auth/*',
]);

const routes = [
  ...new Set(
    app.routes
      .filter((route) => route.method !== 'ALL')
      .map((route) => `${route.method} ${route.path}`),
  ),
].map((key) => {
  const [method = '', pattern = ''] = key.split(' ');
  const path = pattern.replaceAll(/:[^/]+/g, 'x').replace('*', 'a/b');
  return { key, method, path };
});

const foreign = {
  cookie: 'allotr.session_token=made-up',
  origin: 'https://elsewhere.example.test',
};

const writes = [
  ...routes.filter((route) => route.method !== 'GET'),
  // Paths with no handler are still behind the check.
  { method: 'POST', path: '/v1' },
  { method: 'POST', path: '/v1/' },
  { method: 'DELETE', path: '/v1/unknown/deeply/nested/' },
  { method: 'POST', path: '/v1/auth/sign-in/email/' },
];

describe('route guards', () => {
  it('finds the registered routes', () => {
    expect(routes.length).toBeGreaterThan(90);
    for (const key of publicRoutes) {
      expect(routes.map((route) => route.key)).toContain(key);
    }
  });

  it.each(routes.filter((route) => !publicRoutes.has(route.key)))(
    'requires a session for $key',
    async ({ method, path }) => {
      const response = await app.request(path, {
        method,
        headers: { origin: testConfig.baseUrl },
      });
      expect(response.status).toBe(401);
    },
  );

  it.each(writes)(
    'refuses a cross-origin $method $path with a cookie',
    async ({ method, path }) => {
      const response = await app.request(path, { method, headers: foreign });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'origin_mismatch' });
    },
  );

  it.each(['/healthz', '/v1', '/v1/accounts/x/history', '/a/b/c/'])(
    'sets the security headers and a request id on %s',
    async (path) => {
      const response = await app.request(path);
      expect(response.headers.get('content-security-policy')).toContain(
        "default-src 'self'",
      );
      expect(response.headers.get('x-request-id')).not.toBeNull();
    },
  );
});

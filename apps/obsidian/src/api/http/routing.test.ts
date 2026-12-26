import { describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/app.ts';
import { createTestDatabase } from '../testing/database.ts';

// Guards are mounted on wildcard paths, so a change in how the router matches
// them would silently leave routes open. These walk the registered routes.

const app = createTestApp(createTestDatabase());

const publicRoutes = new Set(['GET /openapi.json']);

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

describe('route guards', () => {
  it('finds the registered routes', () => {
    expect(routes.length).toBeGreaterThan(70);
  });

  it.each(routes.filter((route) => !publicRoutes.has(route.key)))(
    'requires a user for $key',
    async ({ method, path }) => {
      const response = await app.request(path, { method });
      expect(response.status).toBe(401);
    },
  );
});

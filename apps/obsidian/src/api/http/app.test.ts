import { describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/app.ts';
import { createTestDatabase } from '../testing/database.ts';

describe('createApp', () => {
  it('hides internal errors behind a generic problem', async () => {
    const app = createTestApp(createTestDatabase());
    app.get('/boom', () => {
      throw new Error('secret internal detail');
    });

    const response = await app.request('/boom');

    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe(
      'application/problem+json',
    );
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
    });
    expect(body).not.toContain('secret internal detail');
  });

  it('turns a thrown non-error into the same generic problem', async () => {
    const app = createTestApp(createTestDatabase());
    app.get('/boom', () => {
      // Deliberately not an Error: a library may do this.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'secret internal detail';
    });

    const response = await app.request('/boom');

    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toBe(
      'application/problem+json',
    );
    expect(await response.text()).not.toContain('secret internal detail');
  });
});

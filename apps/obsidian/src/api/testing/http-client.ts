import { TEST_USER_HEADER } from './app.ts';

// Calls the app in-process as one user.
export interface TestResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

export interface TestClient {
  request(
    method: string,
    path: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<TestResponse>;
  get(path: string): Promise<TestResponse>;
  post(
    path: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<TestResponse>;
  patch(path: string, body?: unknown): Promise<TestResponse>;
  put(path: string, body?: unknown): Promise<TestResponse>;
  delete(path: string): Promise<TestResponse>;
}

export function createClient(
  app: {
    request(path: string, init?: RequestInit): Response | Promise<Response>;
  },
  userId?: string,
): TestClient {
  async function request(
    method: string,
    path: string,
    body?: unknown,
    requestHeaders: Readonly<Record<string, string>> = {},
  ): Promise<TestResponse> {
    const headers = new Headers(requestHeaders);
    if (userId !== undefined) headers.set(TEST_USER_HEADER, userId);
    if (body !== undefined) headers.set('content-type', 'application/json');
    const response = await app.request(path, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      // Text downloads (CSV, Beancount) stay text.
      body:
        text === ''
          ? undefined
          : /json/.test(response.headers.get('content-type') ?? 'json')
            ? (JSON.parse(text) as unknown)
            : text,
    };
  }

  return {
    request,
    get: (path) => request('GET', path),
    post: (path, body, headers) => request('POST', path, body ?? {}, headers),
    patch: (path, body) => request('PATCH', path, body ?? {}),
    put: (path, body) => request('PUT', path, body ?? {}),
    delete: (path) => request('DELETE', path),
  };
}

import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishGithub } from '../src/lib/admin/auth';
import { adminConfig, type AdminEnv } from '../src/lib/admin/config';
import { adminHeaders } from '../src/lib/admin/guard';
import { csrfToken, FLOW_COOKIE, hash, IDLE_SECONDS, readSession, SESSION_COOKIE } from '../src/lib/admin/session';
import { GET as legacy } from '../src/pages/api/admin/comments';
import { POST as activity } from '../src/pages/api/admin/auth/activity';
import { GET as start } from '../src/pages/api/admin/auth/github';
import { POST as logout } from '../src/pages/api/admin/auth/logout';
import { DELETE, GET, POST } from '../src/pages/api/admin/moderation';

vi.mock('../src/lib/collections', () => ({ getPublishedPosts: async () => [] }));

const origin = 'https://vincentko.top';
const now = 1_800_000_000;
let sql: DatabaseSync;
let env: AdminEnv;
let config: NonNullable<ReturnType<typeof adminConfig>>;
const migrations = ['0001_comments', '0002_admin'].map((name) => readFileSync(`migrations/${name}.sql`, 'utf8'));

function statement(db: DatabaseSync, query: string, parameters: SQLInputValue[] = []) {
  return {
    bind: (...values: SQLInputValue[]) => statement(db, query, values),
    first: async <T>() => db.prepare(query).get(...parameters) as T | null ?? null,
    all: async <T>() => {
      const prepared = db.prepare(query);
      if (!prepared.columns().length) {
        prepared.run(...parameters);
        return { results: [] as T[] };
      }
      return { results: prepared.all(...parameters) as T[] };
    },
    run: async () => db.prepare(query).run(...parameters),
  };
}

beforeEach(() => {
  sql = new DatabaseSync(':memory:');
  for (const migration of migrations) sql.exec(migration);
  env = {
    COMMENTS_DB: {
      prepare: (query) => statement(sql, query),
      batch: async (queries) => {
        sql.exec('BEGIN');
        try {
          const result = [];
          for (const query of queries) result.push(await query.all<never>());
          sql.exec('COMMIT');
          return result;
        } catch (err) {
          sql.exec('ROLLBACK');
          throw err;
        }
      },
    },
    ADMIN_ORIGIN: origin,
    GH_CLIENT_ID: 'mock-client-id',
    GH_CLIENT_SECRET: 'mock-client-secret',
    GH_INSTALLATION_ID: '123',
    GH_OWNER_ID: '29779326',
    GH_REPO_ID: '1488290627',
    ADMIN_SESSION_SECRET: 'mock-secret-for-tests-only-mock-secret',
    COMMENTS_ADMIN_TOKEN: 'mock-legacy-token',
  };
  config = adminConfig(new Request(origin), env)!;
  vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
});

afterEach(() => {
  vi.restoreAllMocks();
  sql.close();
});

function request(path: string, init?: RequestInit) {
  return new Request(new URL(path, origin), init);
}

async function route(handler: APIRoute, req: Request, vars = env) {
  const context = { request: req, url: new URL(req.url), locals: { runtime: { env: vars } } };
  return adminHeaders(await handler(context as unknown as Parameters<APIRoute>[0]), false);
}

function requestCookie(cookie: string) { return cookie.split(';')[0]!; }

async function flow() {
  const response = await route(start, request('/api/admin/auth/github'));
  const authorization = new URL(response.headers.get('location')!);
  const browser = requestCookie(response.headers.get('set-cookie')!);
  const path = '/api/admin/auth/github/callback?' + new URLSearchParams({
    state: authorization.searchParams.get('state')!, code: 'mock-code',
  });
  return { response, authorization, browser, path };
}

function provider({ id = 29779326, repos = [1488290627], status = 200, expiry = 28800, secondPage = false } = {}) {
  return vi.fn<typeof fetch>(async (url, options) => {
    switch (String(url)) {
      case 'https://github.com/login/oauth/access_token':
        return Response.json({ access_token: 'mock-user-token', expires_in: expiry });
      case 'https://api.github.com/user':
        expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer mock-user-token');
        return Response.json({ id, login: 'mock-owner' });
      case 'https://api.github.com/user/installations/123/repositories?per_page=100&page=1':
        return secondPage ? Response.json({ repositories: [{ id: 2 }] }, {
          headers: { Link: '<https://api.github.com/example>; rel="next"' },
        }) : Response.json({ repositories: repos.map((id) => ({ id })) }, { status });
      case 'https://api.github.com/user/installations/123/repositories?per_page=100&page=2':
        return Response.json({ repositories: repos.map((id) => ({ id })) }, { status });
      default: throw new Error('unexpected mock provider request');
    }
  });
}

async function login(mock = provider()) {
  const { path, browser } = await flow();
  const response = await finishGithub(request(path, { headers: { Cookie: browser } }), config, now, mock);
  const cookie = requestCookie(response.headers.getSetCookie()[0] ?? '');
  const session = await readSession(request('/admin', { headers: { Cookie: cookie } }), config, now);
  const csrf = session ? await csrfToken(config, session) : '';
  return { response, cookie, session, csrf };
}

function write(path: string, auth: { cookie: string; csrf: string }, input: object = {}, method = 'POST', headers = {}) {
  return request(path, {
    method,
    headers: { Cookie: auth.cookie, Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': auth.csrf, ...headers },
    body: JSON.stringify(input),
  });
}

function id(i: number) {
  return `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
}

function comment(i: number, state = 'pending', article = 'archives/第一篇') {
  sql.prepare("INSERT INTO comments VALUES (?, ?, NULL, '访客', '正文', ?, 0, ?)").run(id(i), article, state, now);
}

const moderation = '/api/admin/moderation';

describe('GitHub App and admin session', () => {
  it('binds PKCE and browser cookie to an expiring owner session, including paginated installations', async () => {
    const { response, authorization, browser, path } = await flow();
    const mock = provider({ secondPage: true });
    expect(response.status).toBe(302);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(authorization.origin).toBe('https://github.com');
    expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorization.searchParams.get('redirect_uri')).toBe(origin + '/api/admin/auth/github/callback');
    expect(browser.startsWith(FLOW_COOKIE + '=')).toBe(true);
    expect(sql.prepare('SELECT state_hash FROM admin_auth_flows').get()?.state_hash).not.toBe(authorization.searchParams.get('state'));

    const complete = await finishGithub(request(path, { headers: { Cookie: browser } }), config, now, mock);
    const verifier = (mock.mock.calls[0]?.[1]?.body as URLSearchParams).get('code_verifier')!;
    expect(await hash(verifier)).toBe(authorization.searchParams.get('code_challenge'));
    expect(complete.status).toBe(303);
    expect(complete.headers.get('location')).toBe('/admin');
    const setCookie = complete.headers.getSetCookie()[0]!;
    expect(setCookie).toMatch(/^__Host-vk-admin=.+; Max-Age=28800; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
    const cookie = requestCookie(setCookie);
    const stored = sql.prepare('SELECT sid_hash, token_cipher, iv FROM admin_sessions').get()!;
    expect(stored.sid_hash).toBe(await hash(cookie.slice(SESSION_COOKIE.length + 1)));
    expect(stored.token_cipher).not.toBe('mock-user-token');
    expect(String(stored.iv)).toHaveLength(16);
    await expect(readSession(request('/admin', { headers: { Cookie: cookie } }), config, now))
      .resolves.toMatchObject({ github_user_id: 29779326, github_login: 'mock-owner' });
  });

  it.each([{ id: 9 }, { status: 403 }, { repos: [7] }, { expiry: 0 }])('denies an invalid authorization %j', async (options) => {
    const { response } = await login(provider(options));
    expect(response.status).toBe(403);
    expect(sql.prepare('SELECT * FROM admin_sessions').all()).toEqual([]);
  });

  it('rejects mismatched browser, replay, expired state and a different callback URL', async () => {
    const { browser, path } = await flow();
    const mock = provider();
    expect((await finishGithub(request(path), config, now, mock)).status).toBe(403);
    expect((await finishGithub(request(path, { headers: { Cookie: `${FLOW_COOKIE}=${'A'.repeat(43)}` } }), config, now, mock)).status).toBe(403);
    expect((await finishGithub(request('/wrong', { headers: { Cookie: browser } }), config, now, mock)).status).toBe(403);
    expect(mock).not.toHaveBeenCalled();
    const callback = request(path, { headers: { Cookie: browser } });
    expect((await finishGithub(callback, config, now, mock)).status).toBe(303);
    expect((await finishGithub(callback, config, now, mock)).status).toBe(403);
    const expired = await flow();
    expect((await finishGithub(request(expired.path, { headers: { Cookie: expired.browser } }), config, now + 600, mock)).status).toBe(403);
    expect(sql.prepare('SELECT * FROM admin_auth_flows').all()).toEqual([]);
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it('enforces CSRF, origin and JSON and consumes logout', async () => {
    const auth = await login();
    const path = '/api/admin/auth/logout';
    expect((await route(logout, write(path, { ...auth, csrf: '' }))).status).toBe(403);
    expect((await route(logout, write(path, auth, {}, 'POST', { 'X-CSRF-Token': 'A'.repeat(43) }))).status).toBe(403);
    expect((await route(logout, write(path, auth, {}, 'POST', { Origin: 'https://other.example' }))).status).toBe(403);
    expect((await route(logout, write(path, auth, {}, 'POST', { 'Content-Type': 'text/plain' }))).status).toBe(415);
    const response = await route(logout, write(path, auth));
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await route(logout, write(path, auth))).status).toBe(401);
  });

  it('expires idle and absolute sessions, and only renews explicit activity', async () => {
    const auth = await login(provider({ expiry: 4000 }));
    vi.mocked(Date.now).mockReturnValue((now + IDLE_SECONDS - 1) * 1000);
    const read = () => route(GET, request(moderation + '?state=pending', { headers: { Cookie: auth.cookie } }));
    expect((await read()).status).toBe(200);
    expect(sql.prepare('SELECT last_seen_s FROM admin_sessions').get()?.last_seen_s).toBe(now);
    expect((await route(activity, write('/api/admin/auth/activity', auth))).status).toBe(204);
    vi.mocked(Date.now).mockReturnValue((now + IDLE_SECONDS) * 1000);
    expect((await read()).status).toBe(200);
    vi.mocked(Date.now).mockReturnValue((now + 4000) * 1000);
    expect((await read()).status).toBe(401);
    vi.mocked(Date.now).mockReturnValue(now * 1000);
    const idle = await login();
    vi.mocked(Date.now).mockReturnValue((now + IDLE_SECONDS) * 1000);
    expect((await route(GET, request(moderation + '?state=pending', { headers: { Cookie: idle.cookie } }))).status).toBe(401);
  });

  it('restricts the origin and returns security headers', async () => {
    expect((await route(start, request('https://preview.pages.dev/api/admin/auth/github'))).status).toBe(403);
    expect((await route(start, request('https://preview.pages.dev/api/admin/auth/github'), { ...env, ADMIN_ORIGIN: 'https://preview.pages.dev' })).status).toBe(403);
    expect((await route(start, request('/api/admin/auth/github', { headers: { Host: 'preview.pages.dev' } }))).status).toBe(403);
    expect((await route(start, request('/api/admin/auth/github'), { ...env, GH_CLIENT_SECRET: undefined })).status).toBe(403);
    const api = await route(GET, request(moderation));
    expect(api.status).toBe(401);
    expect(api.headers.get('cache-control')).toBe('private, no-store');
    expect(api.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const page = adminHeaders(new Response('admin'), true);
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
  });
});

describe('comment moderation', () => {
  it('filters and paginates tied timestamps without triggering cleanup and binds the cursor to filters', async () => {
    const auth = await login();
    for (let i = 1; i <= 23; i++) comment(i);
    comment(24, 'pending', 'archives/另一篇');
    comment(25, 'published');
    sql.prepare('UPDATE comments SET created_s = ? WHERE id = ?').run(now - 9 * 86400, id(24));
    const read = (params: Record<string, string>) => route(GET, request(moderation + '?' + new URLSearchParams(params), { headers: { Cookie: auth.cookie } }));
    const params = { state: 'pending', article: 'archives/第一篇' };
    const first = await (await read(params)).json();
    expect(first.items).toHaveLength(20);
    expect(first.items[0]).toMatchObject({ article: params.article, state: 'pending', parentId: null, isOwner: false, nick: '访客', body: '正文', createdAt: now * 1000 });
    const second = await (await read({ ...params, cursor: first.nextCursor })).json();
    expect(second.items.map((item: { id: string }) => item.id)).toEqual([id(21), id(22), id(23)]);
    expect(second.nextCursor).toBeNull();
    expect((await read({ state: 'published', article: params.article, cursor: first.nextCursor })).status).toBe(400);
    expect((await read({ ...params, article: 'archives/另一篇', cursor: first.nextCursor })).status).toBe(400);
    expect((await (await read({ state: 'published', article: params.article })).json()).items.map((item: { id: string }) => item.id)).toEqual([id(25)]);
    expect(sql.prepare('SELECT id FROM comments WHERE id = ?').get(id(24))).toBeDefined();
  });

  it('retries approval, rejection and reply and applies existing root/leaf removal rules', async () => {
    const auth = await login();
    const post = (input: object) => route(POST, write(moderation, auth, input));
    const remove = (commentId: string) => route(DELETE, write(`${moderation}?id=${commentId}`, auth, {}, 'DELETE'));
    comment(1);
    comment(2);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await post({ action: 'approve', id: id(1) })).status).toBe(200);
      expect((await post({ action: 'reject', id: id(2) })).status).toBe(200);
    }
    const reply = { action: 'reply', parentId: id(1), body: '站长回复', requestId: id(3) };
    expect((await post(reply)).status).toBe(201);
    expect((await post(reply)).status).toBe(200);
    expect((await post({ ...reply, body: '变更' })).status).toBe(409);
    expect(sql.prepare('SELECT id, is_owner FROM comments WHERE parent_id = ?').all(id(1))).toEqual([{ id: id(3), is_owner: 1 }]);
    expect((await post({ ...reply, parentId: id(3), requestId: id(4) })).status).toBe(404);
    expect((await remove(id(1))).status).toBe(200);
    expect(sql.prepare('SELECT state, nick, body FROM comments WHERE id = ?').get(id(1))).toEqual({ state: 'deleted', nick: '', body: '' });
    expect((await post({ ...reply, requestId: id(5) })).status).toBe(404);
    expect((await remove(id(3))).status).toBe(200);
    expect((await post(reply)).status).toBe(200);
    expect(sql.prepare('SELECT id FROM comments WHERE id = ?').get(id(3))).toBeUndefined();
  });

  it('preserves legacy Bearer moderation and denies Bearer on the session route', async () => {
    const headers = { Authorization: 'Bearer mock-legacy-token', Cookie: 'vk-comments-pass=visitor' };
    comment(1);
    expect((await route(legacy, request('/api/admin/comments', { headers }))).status).toBe(200);
    expect((await route(GET, request(moderation + '?state=pending', { headers }))).status).toBe(401);
  });
});

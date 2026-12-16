import type { APIRoute } from 'astro';
import { readFileSync, readdirSync } from 'node:fs';
import { parsePost, serializePost } from '../src/lib/admin/post-source';
import { githubPosts } from '../src/lib/admin/post-git';
import { createDraft, listPosts } from '../src/lib/admin/post-api';
import { drafts } from '../src/lib/admin/post-drafts';
import { slugKey, validateForPublish } from '../src/lib/admin/post-input';
import { previewMarkdown } from '../src/lib/admin/post-preview';
import { DELETE as draftDelete, PUT as draftPut } from '../src/pages/api/admin/drafts/[id]';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishGithub } from '../src/lib/admin/auth';
import { adminConfig, type AdminEnv } from '../src/lib/admin/config';
import { adminHeaders } from '../src/lib/admin/guard';
import { createSession, csrfToken, FLOW_COOKIE, hash, IDLE_SECONDS, readSession, SESSION_COOKIE } from '../src/lib/admin/session';
import { GET as legacy } from '../src/pages/api/admin/comments';
import { POST as activity } from '../src/pages/api/admin/auth/activity';
import { GET as start } from '../src/pages/api/admin/auth/github';
import { POST as logout } from '../src/pages/api/admin/auth/logout';
import { DELETE, GET, POST } from '../src/pages/api/admin/moderation';
import { POST as submitPost } from '../src/pages/api/admin/publications/index';
import { GET as checkPost } from '../src/pages/api/admin/publications/[id]/index';
import { POST as reconcilePost } from '../src/pages/api/admin/publications/[id]/reconcile';
import { POST as rebasePost } from '../src/pages/api/admin/publications/rebase';
import { createHash } from 'node:crypto';

vi.mock('../src/lib/collections', () => ({ getPublishedPosts: async () => [] }));

const origin = 'https://vincentko.top';
const now = 1_800_000_000;
let sql: DatabaseSync;
let env: AdminEnv;
let config: NonNullable<ReturnType<typeof adminConfig>>;
const migrations = readdirSync('migrations').sort().map((name) => readFileSync(`migrations/${name}`, 'utf8'));
describe('Phase 4 articles', () => {
  it('round-trips every local Markdown article and retains old timestamp text after a field edit', () => {
    for (const filename of readdirSync('src/content/posts').filter((name) => name.endsWith('.md'))) {
      const source = readFileSync('src/content/posts/' + filename, 'utf8');
      const post = parsePost(source);
      expect(post.readOnly, filename).toBe(false);
      expect(serializePost(post.frontmatter, post.body, source), filename).toBe(source);
      const changed = serializePost({ ...post.frontmatter, title: '修改后的标题' }, post.body, source);
      expect(parsePost(changed).frontmatter.updatedAt).toBe(post.frontmatter.updatedAt);
    }
    const source = '---\r\ntitle: old\r\ncustom: { nested: true }\r\npublishedAt: 2023-06-11T15:55:43.437084336Z\r\n---\r\n正文';
    const post = parsePost(source);
    expect(serializePost({ ...post.frontmatter, title: 'new' }, post.body, source))
      .toBe(source.replace('title: old', 'title: new'));
    expect(parsePost('---\na: &x value\nb: *x\n---\ntext').readOnly).toBe(true);
    expect(slugKey('中.A-e\u0301')).toBe('中.A-é');
    expect(slugKey('../unsafe')).toBeUndefined();
    expect(validateForPublish({ title: '未来', slug: '未来', publishedAt: '2999-01-01' })).toBeUndefined();
  });

  it('reads only regular .md blobs, merges the draft, and checks route and filename collisions', async () => {
    const sha = 'a'.repeat(40);
    const safePath = 'src/content/posts/中文.A.md';
    const source = '---\ntitle: 原文\nslug: 原文.A\npublishedAt: 2023-01-01\n---\n原始正文';
    const entry = { path: safePath, mode: '100644', type: 'blob', sha };
    const github = vi.fn<typeof fetch>(async (url, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer mock-token');
      switch (String(url)) {
        case 'https://api.github.com/repositories/1488290627':
          return Response.json({ id: 1488290627, full_name: 'forrany/vincentko-site' });
        case 'https://api.github.com/repos/forrany/vincentko-site/git/trees/main?recursive=1':
          return Response.json({ truncated: false, tree: [entry,
            { ...entry, path: 'src/content/posts/link.md', mode: '120000' },
            ...['../x.md', 'sub/x.md', 'x.MD', 'x.mdx'].map((path) => ({ ...entry, path: 'src/content/posts/' + path })),
          ] });
        case 'https://api.github.com/repos/forrany/vincentko-site/git/blobs/' + sha:
          return Response.json({ sha, encoding: 'base64', size: Buffer.byteLength(source), content: Buffer.from(source).toString('base64') });
        default:
          throw new Error('unexpected request');
      }
    });
    vi.stubGlobal('fetch', github);
    try {
      const cookie = await createSession(config, { id: config.ownerId, login: 'owner' }, 'mock-token', now + 3600, now, null);
      const req = request('/admin', { headers: { cookie } });
      const session = (await readSession(req, config, now))!;
      const repo = await githubPosts(config.repoId, 'mock-token', github);
      expect(repo.files.map(({ path }) => path)).toEqual([safePath]);
      const postId = repo.files[0]!.id;
      const init = await createDraft(config, session, { postId }, now);
      expect(init.status).toBe(201);
      const { id } = await init.json();
      expect((await listPosts(repo, drafts(config), 1, '')).items).toMatchObject([{ blobSha: sha, draftId: id, hasDraftChanges: true, revision: 1 }]);
      for (const slug of ['中文.A', '原文.A', 'link']) {
        const rejected = await createDraft(config, session, { frontmatter: { slug }, body: '' }, now);
        expect(rejected.status, slug).toBe(409);
      }
      const headers = { cookie, origin, 'content-type': 'application/json', 'x-csrf-token': await csrfToken(config, session) };
      const legacyUpdate = { frontmatter: { title: '本地', slug: '原文.A' }, body: '草稿正文', revision: 1 };
      const update = async (method: string, input: object, options = headers) => {
        const req = request('/api/admin/drafts/' + id, { method, headers: options, body: JSON.stringify(input) });
        const context = { request: req, url: new URL(req.url), params: { id }, locals: { runtime: { env } } };
        return adminHeaders(await (method === 'PUT' ? draftPut : draftDelete)(context as unknown as Parameters<APIRoute>[0]), false);
      };
      expect((await update('PUT', legacyUpdate, { ...headers, origin: 'https://example.org' })).status).toBe(403);
      const saved = await update('PUT', legacyUpdate);
      expect(saved.headers.get('cache-control')).toContain('no-store');
      expect(await saved.json()).toMatchObject({ revision: 2, body: '草稿正文' });
      const stale = await update('PUT', legacyUpdate);
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ current: { revision: 2, body: '草稿正文' } });
      expect(await drafts({ ...config, ownerId: config.ownerId + 1 }).get(id)).toBeNull();
      expect((await update('DELETE', { revision: 2 })).status).toBe(200);
      expect(await drafts(config).get(id)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sanitizes Markdown preview and represents Halo text, tables, and images without fetching assets', async () => {
    const html = await previewMarkdown('# 标题\n\n<script>alert(1)</script>\n\n<img src="https://example.org/x" onerror="alert(1)" alt="图">\n\n[危险](javascript:alert(1))\n\n| A |\n| - |\n| B |');
    expect(html).toContain('<h2>标题</h2>');
    expect(html).toContain('<img alt="图"');
    expect(html).toContain('<table>');
    expect(html).not.toMatch(/<script|onerror|javascript:|(?:src|href)=/i);
    expect(readFileSync('src/components/admin/Articles.tsx', 'utf8')).toContain('sandbox=""');
  });
});

function statement(db: DatabaseSync, query: string, parameters: SQLInputValue[] = []) {
  return {
    bind: (...values: SQLInputValue[]) => statement(db, query, values),
    first: async <T>() => db.prepare(query).get(...parameters) as T | null ?? null,
    execute: <T>() => {
      const prepared = db.prepare(query);
      if (!prepared.columns().length) {
        prepared.run(...parameters);
        return { results: [] as T[] };
      }
      return { results: prepared.all(...parameters) as T[] };
    },
    all: async <T>(): Promise<{ results: T[] }> => statement(db, query, parameters).execute<T>(),
    run: async () => db.prepare(query).run(...parameters),
  };
}

beforeEach(() => {
  sql = new DatabaseSync(':memory:');
  for (const migration of migrations) sql.exec(migration);
  env = {
    COMMENTS_DB: {
      prepare: (query) => statement(sql, query),
      batch: async <T>(queries: Parameters<NonNullable<AdminEnv['COMMENTS_DB']>['batch']>[0]) => {
        sql.exec('BEGIN');
        try {
          const result = queries.map((query) => (query as ReturnType<typeof statement>).execute<T>());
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

describe('Phase 5 publications', () => {
  const path = 'src/content/posts/你好.md';
  const sha = 'c'.repeat(40);
  const newer = 'd'.repeat(40);
  const old = '---\ntitle: 原文\nslug: 你好\npublishedAt: 2024-01-01\n---\n已公开正文\n';
  const frontmatter = { title: '文章', slug: '你好', publishedAt: '2024-01-01' };
  const blob = (source: string) => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');

  async function fixture(source?: string) {
    let current = source;
    let committed: { source: string; message: string } | undefined;
    const mock = {
      writes: [] as Record<string, string>[], uncertain: false, race: false, historyVisible: true,
      release: '', online: false, replaced: false, runs: [] as object[], jobs: [] as object[],
      overrideMain: (content: string) => { current = content; },
    };
    const draft = (await drafts(config).create({ frontmatter, body: '本地正文 😀', slug: '你好' }, now,
      source === undefined ? undefined : { path, sha: blob(source) }))!;
    const cookie = await createSession(config, { id: config.ownerId, login: 'owner' }, 'mock-token', now + 3600, now, null);
    const session = (await readSession(request('/admin', { headers: { cookie } }), config, now))!;
    const headers = { cookie, origin, 'content-type': 'application/json', 'x-csrf-token': await csrfToken(config, session) };
    async function api(handler: APIRoute, method: string, data?: unknown, id?: string, opts = headers) {
      const req = request('/api/admin/publications' + (id ? '/' + id : ''), {
        method, headers: opts, body: data === undefined ? undefined : JSON.stringify(data),
      });
      const context = { request: req, url: new URL(req.url), params: { id }, locals: { runtime: { env } } };
      return adminHeaders(await handler(context as unknown as Parameters<APIRoute>[0]), false);
    }
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const route = decodeURIComponent(url.pathname);
      if (url.origin === origin) {
        expect(new Headers(init?.headers).has('Authorization')).toBe(false);
        if (route === '/release.json') return Response.json({ sha: mock.release });
        if (route === '/archives/你好') return new Response(null, { status: mock.online ? 200 : 404 });
        if (route === '/search-index.json') return Response.json(mock.online ? [{ type: 'post', url: '/archives/你好' }] : []);
      }
      expect(url.origin).toBe('https://api.github.com');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer mock-token');
      if (route.startsWith('/repositories/')) return Response.json({ id: config.repoId, full_name: 'forrany/vincentko-site' });
      const endpoint = route.replace('/repos/forrany/vincentko-site', '');
      if (endpoint === '/git/trees/main') return Response.json({ truncated: false, tree: current === undefined ? []
        : [{ path, mode: '100644', type: 'blob', sha: blob(current) }] });
      if (endpoint.startsWith('/git/blobs/') && current !== undefined) {
        return Response.json({ sha: blob(current), encoding: 'base64', size: Buffer.byteLength(current),
          content: Buffer.from(current).toString('base64') });
      }
      if (endpoint === '/contents/' + path && init?.method === 'PUT') {
        const write = JSON.parse(String(init.body));
        mock.writes.push(write);
        if (mock.race) current = 'external edit';
        if ((current === undefined ? undefined : blob(current)) !== write.sha) return new Response(null, { status: 409 });
        current = Buffer.from(write.content, 'base64').toString();
        committed = { source: current, message: write.message };
        if (mock.uncertain) throw new TypeError('transport error with private token');
        return Response.json({ content: { sha: blob(current), path }, commit: { sha } });
      }
      if (endpoint === '/commits') {
        expect(url.searchParams.get('path')).toBe(path);
        return Response.json(committed && mock.historyVisible ? [{ sha, commit: { message: committed.message } }] : []);
      }
      if (endpoint === '/contents/' + path && committed) {
        const source = mock.replaced ? 'replacement' : committed.source;
        return Response.json({ type: 'file', path, sha: blob(source), encoding: 'base64',
          content: Buffer.from(source).toString('base64') });
      }
      if (endpoint.endsWith('/deploy-pages.yml/runs')) {
        expect(url.searchParams.get('head_sha')).toBe(sha);
        expect(url.searchParams.get('branch')).toBe('main');
        return Response.json({ workflow_runs: mock.runs });
      }
      if (/\/actions\/runs\/\d+\/attempts\/\d+\/jobs$/.test(endpoint)) return Response.json({ jobs: mock.jobs });
      if (endpoint === '/compare/' + sha + '...' + newer) return Response.json({ status: 'ahead' });
      throw new Error('unexpected mock request ' + endpoint);
    });
    const make = (action: 'publish' | 'unpublish' = 'publish', revision = 1) =>
      ({ draftId: draft.id, revision, action, requestId: crypto.randomUUID() });
    return { mock, draft, api, headers, make, fetcher };
  }

  it('freezes UTF-8 bytes, deduplicates concurrent requests and same-version clicks, and locks the first slug', async () => {
    const { mock, draft, api, make } = await fixture();
    const input = make();
    const results = await Promise.all([api(submitPost, 'POST', input), api(submitPost, 'POST', input)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 202]);
    const jobs = await Promise.all(results.map((response) => response.json()));
    expect(jobs[0].id).toBe(jobs[1].id);
    const alias = make();
    expect(await (await api(submitPost, 'POST', alias)).json()).toMatchObject({ id: jobs[0].id });
    expect((await api(submitPost, 'POST', { ...alias, action: 'unpublish' })).status).toBe(409);
    expect(mock.writes).toHaveLength(1);
    expect(mock.writes[0]).toMatchObject({ branch: 'main', message: 'admin publish [' + jobs[0].id + ']' });
    expect(mock.writes[0]).not.toHaveProperty('sha');
    expect(parsePost(Buffer.from(mock.writes[0]!.content!, 'base64').toString())).toMatchObject({
      frontmatter: { ...frontmatter, draft: false }, body: draft.body,
    });
    expect(await drafts(config).get(draft.id)).toMatchObject({ path, publishedRevision: 1 });
    sql.prepare('UPDATE post_drafts SET frontmatter_json = ?, revision = 2 WHERE id = ?')
      .run(JSON.stringify({ ...frontmatter, slug: '改名' }), draft.id);
    expect(await (await api(submitPost, 'POST', make('publish', 2))).json()).toEqual({ error: 'slug_locked' });
  });

  it('generates unpublish from the exact main blob and verifies removal from the domain and index', async () => {
    const { mock, draft, api, make } = await fixture(old);
    const response = await api(submitPost, 'POST', make('unpublish'));
    const job = await response.json();
    expect(response.status).toBe(202);
    expect(mock.writes[0]).toMatchObject({ sha: blob(old), branch: 'main' });
    const actual = Buffer.from(mock.writes[0]!.content!, 'base64').toString();
    expect(actual).toBe(old.replace('\n---\n已公开', '\ndraft: true\n---\n已公开'));
    expect(await drafts(config).get(draft.id)).toMatchObject({ body: draft.body, publishedRevision: null, baseBlobSha: blob(actual) });
    mock.release = sha;
    mock.online = true;
    expect(await (await api(checkPost, 'GET', undefined, job.id)).json()).toMatchObject({ status: 'waiting_build' });
    mock.online = false;
    expect(await (await api(checkPost, 'GET', undefined, job.id)).json()).toMatchObject({ status: 'unpublished', nextPollMs: null });
    expect(mock.writes).toHaveLength(1);
  });

  it('prevents stale or externally changed blobs and supports an explicitly refreshed baseline', async () => {
    const { mock, draft, api, make, headers } = await fixture(old);
    expect((await api(submitPost, 'POST', make(), undefined, { ...headers, origin: 'https://wrong.example' })).status).toBe(403);
    expect((await api(submitPost, 'POST', make('publish', 2))).status).toBe(409);
    mock.race = true;
    const rejected = await api(submitPost, 'POST', make());
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ status: 'failed', error: 'blob_conflict' });
    expect((await drafts(config).get(draft.id))?.baseBlobSha).toBe(blob(old));
    const changed = old + 'external update';
    mock.overrideMain(changed);
    mock.race = false;
    const baseline = await api(rebasePost, 'POST', { draftId: draft.id, revision: 1, blobSha: blob(changed) });
    expect(await baseline.json()).toMatchObject({ revision: 2, baseBlobSha: blob(changed) });
    expect((await api(submitPost, 'POST', make('publish', 2))).status).toBe(202);
    expect(mock.writes[1]?.sha).toBe(blob(changed));
  });

  it('keeps an uncertain write locked, refuses to send it again, and reconciles by exact commit and digest', async () => {
    const { mock, draft, api, make } = await fixture(old);
    mock.uncertain = true;
    mock.historyVisible = false;
    const input = make();
    const job = await (await api(submitPost, 'POST', input)).json();
    expect(job).toMatchObject({ status: 'unknown', error: 'write_uncertain', committed: false });
    expect(JSON.stringify(job)).not.toMatch(/token|digest|blob/i);
    expect((await drafts(config).get(draft.id))?.baseBlobSha).toBe(blob(old));
    expect(await (await api(submitPost, 'POST', input)).json()).toMatchObject({ status: 'unknown', id: job.id });
    expect(await (await api(reconcilePost, 'POST', {}, job.id)).json()).toMatchObject({ status: 'unknown' });
    expect((await api(rebasePost, 'POST', { draftId: draft.id, revision: 1, blobSha: blob('unexpected') })).status).toBe(409);
    mock.historyVisible = true;
    expect(await (await api(checkPost, 'GET', undefined, job.id)).json()).toMatchObject({ status: 'unknown' });
    expect(await (await api(reconcilePost, 'POST', {}, job.id)).json()).toMatchObject({ status: 'waiting_build', committed: true });
    expect((await drafts(config).get(draft.id))?.publishedRevision).toBe(1);
    expect(mock.writes).toHaveLength(1);
  });

  it('rejects future publication and keeps deployment timeouts distinct from uncertain writes', async () => {
    const { mock, draft, api, make } = await fixture();
    sql.prepare('UPDATE post_drafts SET frontmatter_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...frontmatter, publishedAt: '2999-01-01' }), draft.id);
    expect((await api(submitPost, 'POST', make())).status).toBe(422);
    expect(mock.writes).toHaveLength(0);
    sql.prepare('UPDATE post_drafts SET frontmatter_json = ? WHERE id = ?').run(JSON.stringify(frontmatter), draft.id);
    const job = await (await api(submitPost, 'POST', make())).json();
    vi.mocked(Date.now).mockReturnValue((now + 46 * 60) * 1000);
    expect(await (await api(checkPost, 'GET', undefined, job.id)).json())
      .toMatchObject({ status: 'timeout_unknown', committed: true, nextPollMs: null });
  });

  it('matches exact workflow SHA and attempts and distinguishes a newer release retaining or replacing the blob', async () => {
    const { mock, api, make, fetcher } = await fixture();
    const job = await (await api(submitPost, 'POST', make())).json();
    const status = async () => (await api(checkPost, 'GET', undefined, job.id)).json();
    const run = { head_branch: 'main', head_sha: sha, id: 17, run_attempt: 2, status: 'in_progress', conclusion: null };
    mock.runs = [{ ...run, head_sha: newer, status: 'completed', conclusion: 'success' }];
    expect(await status()).toMatchObject({ status: 'waiting_build', runId: null });
    mock.runs = [run];
    expect(await status()).toMatchObject({ status: 'building', runAttempt: 2 });
    mock.jobs = [{ name: 'deploy', status: 'in_progress' }];
    expect(await status()).toMatchObject({ status: 'deploying' });
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith('/runs/17/attempts/2/jobs'))).toBe(true);
    mock.runs = [{ ...run, run_attempt: 1, status: 'completed', conclusion: 'success' }];
    expect(await status()).toMatchObject({ status: 'deploying', runAttempt: 2 });
    mock.runs = [{ ...run, status: 'completed', conclusion: 'failure' }];
    expect(await status()).toMatchObject({ status: 'failed', error: 'workflow_failed' });
    mock.runs = [{ ...run, run_attempt: 3, status: 'completed', conclusion: 'success' }];
    expect(await status()).toMatchObject({ status: 'verifying', runAttempt: 3 });
    mock.release = newer;
    mock.online = true;
    expect(await status()).toMatchObject({ status: 'published', viaNewer: true });
    mock.replaced = true;
    expect(await status()).toMatchObject({ status: 'superseded', viaNewer: false });
  });
});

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

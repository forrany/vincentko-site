import type { APIRoute } from 'astro';
import { createCommentsStore, type Comment, type CommentsStoreEnv } from '../../lib/comments-store';

export const prerender = false;

interface CommentsEnv extends CommentsStoreEnv {
  TURNSTILE_SECRET_KEY?: string;
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$(?!\s)/;

function parseSlug(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 450) return null;
  try {
    const slug = decodeURIComponent(input).normalize('NFC');
    if (slug.length > 150 || slug.includes('..')) return null;
    return /^\/(?:archives|posts)\/[\p{L}\p{N}][\p{L}\p{N}\p{M}._-]*$(?!\s)/u.test(slug) ? slug : null;
  } catch {
    return null;
  }
}

function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(data, {
    status,
    headers: { ...headers, 'Cache-Control': 'no-store' },
  });
}

function error(code: string, status: number) {
  return json({ error: code }, status);
}

type CommentsHandler = (
  context: Parameters<APIRoute>[0],
  store: NonNullable<ReturnType<typeof createCommentsStore>>,
  env?: CommentsEnv,
) => Promise<Response>;

function withStore(handler: CommentsHandler): APIRoute {
  return async (context) => {
    const { env } = (context.locals as { runtime?: { env?: CommentsEnv } }).runtime ?? {};
    const store = createCommentsStore(env);
    if (!store) return error('comments_unavailable', 503);
    try {
      return await handler(context, store, env);
    } catch (cause) {
      console.error('Comments API request failed', cause);
      return error('comments_unavailable', 503);
    }
  };
}

async function verifyTurnstile(secret: string, token: string, ip: string) {
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  });
  if (!response.ok) throw new Error('Turnstile verification service unavailable');
  const result: { success?: boolean } = await response.json();
  return result.success === true;
}

function tokensMatch(actual: string, expected: string) {
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export const GET = withStore(async ({ url }, store) => {
  const slug = parseSlug(url.searchParams.get('slug'));
  if (!slug) return error('invalid_slug', 400);

  return json({ items: await store.list(slug) });
});

export const POST = withStore(async ({ request }, store, env) => {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return error('invalid_json', 400);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return error('invalid_json', 400);

  const { slug: rawSlug, author = '', body, parentId, website, turnstileToken } = input as Record<string, unknown>;
  if (website) return json({ ok: true });
  const slug = parseSlug(rawSlug);
  if (!slug) return error('invalid_slug', 400);
  if (typeof author !== 'string' || author.trim().length > 30) return error('invalid_author', 400);
  if (typeof body !== 'string' || !body.trim() || body.length > 2000) return error('invalid_body', 400);

  let parent: string | null = null;
  if (parentId !== undefined && parentId !== null) {
    if (typeof parentId !== 'string' || !uuid.test(parentId)) return error('invalid_parent', 400);
    const comment = await store.get(slug, parentId);
    if (!comment || comment.parentId) return error('invalid_parent', 400);
    parent = parentId;
  }

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (env?.TURNSTILE_SECRET_KEY && (typeof turnstileToken !== 'string'
    || !turnstileToken || !await verifyTurnstile(env.TURNSTILE_SECRET_KEY, turnstileToken, ip))) {
    return error('turnstile_failed', 400);
  }

  const comment: Comment = {
    id: crypto.randomUUID(),
    parentId: parent,
    author: author.trim() || '匿名',
    body: body.trim(),
    createdAt: Date.now(),
  };
  const retryAfter = await store.reserveRateSlot(ip, comment);
  if (retryAfter) return json({ error: 'rate_limited' }, 429, { 'Retry-After': String(retryAfter) });
  await store.create(slug, comment);
  return json(comment, 201);
});

export const DELETE = withStore(async ({ request, url }, store) => {
  const token = await store.getAdminToken();
  if (!token) return error('admin_unavailable', 503);
  if (!tokensMatch(request.headers.get('x-admin-token') ?? '', token)) return error('forbidden', 403);

  const slug = parseSlug(url.searchParams.get('slug'));
  if (!slug) return error('invalid_slug', 400);
  const id = url.searchParams.get('id');
  if (!id || !uuid.test(id)) return error('invalid_id', 400);

  if (!await store.remove(slug, id)) return error('comment_not_found', 404);
  return json({ ok: true });
});

export const ALL: APIRoute = () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST, DELETE' });

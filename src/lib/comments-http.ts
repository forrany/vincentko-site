import type { APIRoute } from 'astro';
import { getPublishedPosts } from './collections';
import { createCommentsStore, type CommentsEnv, type Cursor } from './comments-store';
import { SITE } from './site';

export const OWNER_NICK = SITE.author;
const MAX_BYTES = 16 * 1024;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
let publishedArticles: Promise<Map<string, string>> | undefined;

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && uuid.test(value);
}

export async function articleFor(slug: string | null) {
  if (!slug || slug.length > 450 || !/^\/(archives|posts)\//.test(slug)) return;
  let path: string;
  try {
    path = decodeURIComponent(slug.replace(/^\/posts\//, '/archives/')).normalize('NFC');
  } catch {
    return;
  }
  publishedArticles ??= getPublishedPosts()
    .then((posts) => new Map(posts.map(({ data }) => [`/archives/${data.slug.normalize('NFC')}`, `archives/${data.slug}`])))
    .catch((error) => {
      publishedArticles = undefined;
      throw error;
    });
  return (await publishedArticles).get(path);
}

export function parseCursor(raw: string | null): Cursor | undefined | null {
  if (raw === null) return;
  const [at, id, extra] = raw.split('.');
  if (extra !== undefined || !at || !/^\d{1,12}$/.test(at) || !isId(id)) return null;
  return { at: Number(at), id };
}

export function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(data, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
}

export function problem(error: string, status: number) {
  return json({ error }, status);
}

export function readBodyText(value: unknown) {
  if (typeof value !== 'string') return;
  const body = value.trim();
  if (body && body.length <= 1500) return body;
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export async function readJson(request: Request, maxBytes = MAX_BYTES): Promise<Record<string, unknown> | Response> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return problem('unsupported_media_type', 415);
  }
  if (Number(request.headers.get('content-length')) > maxBytes) return problem('request_too_large', 413);
  if (!request.body) return problem('invalid_json', 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        await reader.cancel().catch(() => {});
        return problem('request_too_large', 413);
      }
      chunks.push(value);
      size += value.length;
    }
    const buffer = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
    if (!input || typeof input !== 'object' || Array.isArray(input)) return problem('invalid_json', 400);
    return input as Record<string, unknown>;
  } catch {
    return problem('invalid_json', 400);
  } finally {
    reader.releaseLock();
  }
}

export async function digestTags(secret: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (scope: string, ...values: (string | null)[]) => {
    const input = new TextEncoder().encode(JSON.stringify([scope, ...values]));
    const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, input));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
}

type CommentsHandler = (
  context: Parameters<APIRoute>[0],
  store: NonNullable<ReturnType<typeof createCommentsStore>>,
  env: CommentsEnv,
) => Promise<Response>;

export function withStore(handler: CommentsHandler): APIRoute {
  return async (context) => {
    const env = (context.locals as { runtime?: { env?: CommentsEnv } }).runtime?.env;
    const store = createCommentsStore(env);
    if (!env || !store) return problem('comments_unavailable', 503);
    try {
      return await handler(context, store, env);
    } catch {
      console.error('Comments API request failed');
      return problem('comments_unavailable', 503);
    }
  };
}

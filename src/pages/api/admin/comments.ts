import type { APIRoute } from 'astro';
import { isId, json, nowSeconds, OWNER_NICK, parseCursor, problem, readBodyText, readJson, withStore } from '../../../lib/comments-http';
import { publicComment } from '../../../lib/comments-store';

export const prerender = false;

async function authenticated(request: Request, token?: string) {
  if (!token) return problem('admin_unavailable', 503);
  const header = request.headers.get('Authorization') ?? '';
  const encoder = new TextEncoder();
  const [provided, expected] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(header)),
    crypto.subtle.digest('SHA-256', encoder.encode(`Bearer ${token}`)),
  ]);
  const left = new Uint8Array(provided);
  const right = new Uint8Array(expected);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i]! ^ right[i]!;
  return difference === 0 ? undefined : json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
}

export const GET = withStore(async ({ request, url }, store, env) => {
  const denied = await authenticated(request, env.COMMENTS_ADMIN_TOKEN);
  if (denied) return denied;
  const cursor = parseCursor(url.searchParams.get('cursor'));
  if (cursor === null) return problem('invalid_cursor', 400);
  await store.cleanup(nowSeconds());
  return json(await store.pending(cursor));
});

export const POST = withStore(async ({ request }, store, env) => {
  const denied = await authenticated(request, env.COMMENTS_ADMIN_TOKEN);
  if (denied) return denied;
  const input = await readJson(request);
  if (input instanceof Response) return input;
  const at = nowSeconds();
  if (input.action === 'reply') {
    const body = readBodyText(input.body);
    if (!isId(input.parentId) || !body) return problem('invalid_reply', 400);
    await store.cleanup(at);
    const reply = await store.ownerReply(input.parentId, OWNER_NICK, body, at);
    return reply ? json(publicComment(reply), 201) : problem('invalid_parent', 404);
  }
  if (!isId(input.id)) return problem('invalid_id', 400);
  if (input.action === 'approve') {
    await store.cleanup(at);
    const approved = await store.approve(input.id);
    return approved ? json(publicComment(approved)) : problem('not_approvable', 409);
  }
  if (input.action === 'reject') {
    await store.cleanup(at);
    return await store.reject(input.id) ? json({ ok: true }) : problem('comment_not_found', 404);
  }
  return problem('invalid_action', 400);
});

export const DELETE = withStore(async ({ request, url }, store, env) => {
  const denied = await authenticated(request, env.COMMENTS_ADMIN_TOKEN);
  if (denied) return denied;
  const id = url.searchParams.get('id');
  if (!isId(id)) return problem('invalid_id', 400);
  await store.cleanup(nowSeconds());
  return await store.remove(id) ? json({ ok: true }) : problem('comment_not_found', 404);
});

export const ALL: APIRoute = () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST, DELETE' });

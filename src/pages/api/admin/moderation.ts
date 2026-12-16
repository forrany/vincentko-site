import { methodNotAllowed, sessionRoute } from '../../../lib/admin/guard';
import { hash } from '../../../lib/admin/session';
import { digestTags, isId, OWNER_NICK, parseCursor, problem, readBodyText } from '../../../lib/comments-http';
import { createCommentsStore } from '../../../lib/comments-store';

export const prerender = false;

export const GET = sessionRoute('GET', async ({ url }, config) => {
  const state = url.searchParams.get('state');
  if (state !== 'pending' && state !== 'published') return problem('invalid_state', 400);

  const article = url.searchParams.get('article');
  if (article !== null && (article.length > 450 || !/^archives\/[^\s/?#]+$/u.test(article))) {
    return problem('invalid_article', 400);
  }

  const sign = await digestTags(config.sessionSecret);
  const raw = url.searchParams.get('cursor');
  const offset = raw?.lastIndexOf('.') ?? -1;
  const position = raw === null ? null : raw.slice(0, offset);
  const cursor = parseCursor(position);
  if (raw !== null && (!cursor || raw.slice(offset + 1) !== await sign('moderation cursor', state, article, position))) {
    return problem('invalid_cursor', 400);
  }

  const store = createCommentsStore({ COMMENTS_DB: config.db })!;
  const { items, nextCursor } = await store.moderation(state, article ?? undefined, cursor ?? undefined);
  return Response.json({
    items,
    nextCursor: nextCursor ? `${nextCursor}.${await sign('moderation cursor', state, article, nextCursor)}` : null,
  });
});

export const POST = sessionRoute('POST', async (_context, config, now, _session, input) => {
  const store = createCommentsStore({ COMMENTS_DB: config.db })!;
  if (input.action === 'reply') {
    const body = readBodyText(input.body);
    const id = input.requestId === undefined ? crypto.randomUUID() : input.requestId;
    if (!isId(input.parentId) || !isId(id) || !body) return problem('invalid_reply', 400);
    const payload = await hash(JSON.stringify([input.parentId, body]));
    const result = await store.moderationReply(id, input.parentId, OWNER_NICK, body, now, payload);
    if (result === 'conflict') return problem('request_conflict', 409);
    if (result === 'invalid_parent') return problem('invalid_parent', 404);
    return Response.json({ id }, { status: result === 'created' ? 201 : 200 });
  }

  if (!isId(input.id)) return problem('invalid_id', 400);
  if (input.action === 'approve') {
    if (await store.approve(input.id) || (await store.current(input.id))?.state === 'published') {
      return Response.json({ ok: true });
    }
    return problem('not_approvable', 409);
  }
  if (input.action === 'reject') {
    if (await store.reject(input.id) || !await store.current(input.id)) return Response.json({ ok: true });
    return problem('not_rejectable', 409);
  }
  return problem('invalid_action', 400);
});

export const DELETE = sessionRoute('DELETE', async ({ url }, config) => {
  const id = url.searchParams.get('id');
  if (!isId(id)) return problem('invalid_id', 400);
  const store = createCommentsStore({ COMMENTS_DB: config.db })!;
  return await store.remove(id) ? Response.json({ ok: true }) : problem('comment_not_found', 404);
});

export const ALL = () => methodNotAllowed('GET, POST, DELETE');

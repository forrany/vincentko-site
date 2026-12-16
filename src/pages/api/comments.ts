import type { APIRoute } from 'astro';
import {
  articleFor, digestTags, isId, json, nowSeconds, OWNER_NICK, parseCursor, problem, readBodyText, readJson, withStore,
} from '../../lib/comments-http';
import { publicComment, type Submission } from '../../lib/comments-store';
import { hasCommentPass, issueCommentPass } from '../../lib/comments-pass';
import { turnstileMode, verifyTurnstile } from '../../lib/comments-turnstile';

export const prerender = false;

export const GET = withStore(async ({ url }, store) => {
  const article = await articleFor(url.searchParams.get('slug'));
  if (!article) return problem('invalid_slug', 400);
  const cursor = parseCursor(url.searchParams.get('cursor'));
  const parentId = url.searchParams.get('parentId');
  if (cursor === null || (parentId !== null && !isId(parentId))) return problem('invalid_cursor', 400);
  const page = await store.list(article, cursor, parentId ?? undefined);
  return page ? json(page) : problem('invalid_parent', 404);
});

export const POST = withStore(async ({ request, url }, store, env) => {
  if (request.headers.get('origin') !== url.origin) return problem('invalid_origin', 403);
  const input = await readJson(request);
  if (input instanceof Response) return input;
  const { nick = '', parentId = null, website, requestKey, turnstileToken } = input;
  if (website) return problem('rejected', 400);
  if (['isOwner', 'is_owner', 'state', 'createdAt', 'created_s'].some((key) => key in input)) {
    return problem('invalid_fields', 400);
  }
  const article = await articleFor(url.searchParams.get('slug'));
  if (!article) return problem('invalid_slug', 400);
  if (typeof nick !== 'string' || nick.trim().length > 32 || /[\r\n\u202a-\u202e\u2066-\u2069]/u.test(nick)) {
    return problem('invalid_nick', 400);
  }
  const nickname = nick.trim() || '匿名';
  const reserved = nickname.normalize('NFKC').toLowerCase().replace(/[\p{White_Space}\p{Cf}._-]/gu, '');
  if ([OWNER_NICK.toLowerCase().replaceAll(' ', ''), '站长', '管理员', '已删除'].includes(reserved)) {
    return problem('reserved_nick', 400);
  }
  const body = readBodyText(input.body);
  if (!body) return problem('invalid_body', 400);
  if (parentId !== null && !isId(parentId)) return problem('invalid_parent', 400);
  if (!isId(requestKey)) return problem('invalid_request_key', 400);

  const mode = turnstileMode(env, url.hostname);
  const ip = request.headers.get('cf-connecting-ip') || (mode?.local ? '127.0.0.1' : '');
  if (!mode || !env.COMMENTS_HMAC_SECRET || !ip) return problem('verification_unavailable', 503);

  const normalized = body.normalize('NFKC').toLowerCase();
  const links = normalized.match(/(?:[a-z][a-z0-9+.-]*:\/\/[^\s<>]+|\bwww\.[^\s<>]+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|cn|top|io|dev|me|co|xyz|shop|link|info|cc|vip)\b)/giu) ?? [];
  const state = links.length === 1 || /加微\s*信|扫码领|免费领|稳赚|返利|代发广\s*告|加\s*v\s*信/u.test(normalized)
    ? 'pending' : 'published';
  const at = nowSeconds();
  const tag = await digestTags(env.COMMENTS_HMAC_SECRET);
  const [ipTag, requestTag, contentTag, payloadTag] = await Promise.all([
    tag('ip', ip),
    tag('request', requestKey),
    tag('content', ip, article, parentId, normalized.replace(/[\p{White_Space}\p{Cf}]+/gu, ' ').trim()),
    tag('payload', article, parentId, nickname, body),
  ]);

  async function replay() {
    const previous = await store.receipt(requestTag, at);
    if (!previous) return;
    if (previous.payload_tag !== payloadTag) return problem('idempotency_conflict', 409);
    if (previous.accepted_state === 'pending') return json({ status: 'pending' }, 202);
    const saved = await store.current(previous.id);
    return saved?.state === 'published' ? json(publicComment(saved), 201) : problem('comment_removed', 410);
  }

  await store.cleanup(at);
  const previous = await replay();
  if (previous) return previous;
  if (links.length >= 2) return problem('rejected', 400);
  const verifiedSession = await hasCommentPass(env, request, nowSeconds());
  const token = typeof turnstileToken === 'string' && turnstileToken.length <= 2048 ? turnstileToken : '';
  if (!verifiedSession && !token) return problem('turnstile_required', 400);
  // A session can cover several submissions. Each still needs its own unique guard proof.
  const proofTag = verifiedSession ? await tag('session-proof', requestKey)
    : mode.test && token === 'XXXX.DUMMY.TOKEN.XXXX' ? await tag('test-widget-proof', requestKey)
      : await tag('proof', token);

  const item: Submission = {
    id: crypto.randomUUID(), article, parentId, nick: nickname, body, state, at, ipTag, requestTag, contentTag, proofTag, payloadTag,
  };
  async function rejection() {
    const denied = await store.rejection(item);
    if (!denied.validParent) return problem('invalid_parent', 400);
    if (denied.spent) return problem('turnstile_failed', 400);
    if (denied.duplicate) return problem('duplicate_comment', 409);
    if (denied.retryAfter) return json({ error: 'rate_limited' }, 429, { 'Retry-After': String(denied.retryAfter) });
  }

  const preflight = await rejection();
  if (preflight) return (await replay()) ?? preflight;
  let pass: string | undefined;
  if (!verifiedSession) {
    const verificationTag = await tag('verification', requestKey, token);
    const verificationKey = `${verificationTag.slice(0, 8)}-${verificationTag.slice(8, 12)}-4${verificationTag.slice(13, 16)}-a${verificationTag.slice(17, 20)}-${verificationTag.slice(20, 32)}`;
    try {
      if (!await verifyTurnstile(mode.secret, mode.test, token, ip, verificationKey)) {
        return (await replay()) ?? problem('turnstile_failed', 400);
      }
      pass = await issueCommentPass(env, nowSeconds());
    } catch {
      return problem('verification_unavailable', 503);
    }
  }

  // Timestamp admission after validation so network latency cannot shorten the rate window.
  item.at = nowSeconds();
  const saved = await store.submit(item);
  if (saved) {
    const headers = pass ? { 'Set-Cookie': pass } : undefined;
    return state === 'pending' ? json({ status: 'pending' }, 202, headers) : json(publicComment(saved), 201, headers);
  }
  return (await replay()) ?? (await rejection()) ?? problem('submission_conflict', 409);
});

export const ALL: APIRoute = () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });

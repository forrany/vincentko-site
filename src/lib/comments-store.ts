import { REPLY_PAGE_SIZE, type Comment, type CommentPage } from './comments-types';

interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface CommentsDB {
  prepare(sql: string): Statement;
  batch<T>(queries: Statement[]): Promise<{ results: T[] }[]>;
}

export interface CommentsEnv {
  COMMENTS_DB?: CommentsDB;
  COMMENTS_HMAC_SECRET?: string;
  COMMENTS_PASS_SECRET?: string;
  COMMENTS_ADMIN_TOKEN?: string;
  TURNSTILE_SECRET_KEY?: string;
  COMMENTS_TURNSTILE_TEST?: string;
}

type State = 'published' | 'pending' | 'deleted';
type AcceptedState = Exclude<State, 'deleted'>;
interface CommentRow {
  id: string;
  article: string;
  parent_id: string | null;
  nick: string;
  body: string;
  state: State;
  is_owner: number;
  created_s: number;
}

export interface Cursor { at: number; id: string }
export interface Submission {
  id: string;
  article: string;
  parentId: string | null;
  nick: string;
  body: string;
  state: AcceptedState;
  at: number;
  ipTag: string;
  requestTag: string;
  contentTag: string;
  proofTag: string;
  payloadTag: string;
}

type Receipt = { id: string; payload_tag: string; accepted_state: AcceptedState };
const RATE_WINDOW = 600;
const ROOT_LIMIT = 20;
const PENDING_TTL = 7 * 86400;
const GUARD_TTL = 86400;

export function publicComment(row: CommentRow, replies: Comment[] = []): Comment {
  return {
    id: row.id,
    parentId: row.parent_id,
    nick: row.state === 'deleted' ? '已删除' : row.nick,
    body: row.body,
    createdAt: row.created_s * 1000,
    isOwner: row.state !== 'deleted' && row.is_owner === 1,
    replies,
  };
}

function cursorFor(row: CommentRow | undefined): string | null {
  return row ? `${row.created_s}.${row.id}` : null;
}

export function createCommentsStore(env?: CommentsEnv) {
  if (!env?.COMMENTS_DB) return;
  const db = env.COMMENTS_DB;
  const query = (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).bind(...values);
  const current = (id: string) => query('SELECT * FROM comments WHERE id = ?', id).first<CommentRow>();

  const visibleRoot = `(state = 'published' OR (state = 'deleted' AND EXISTS (
    SELECT 1 FROM comments r WHERE r.article = c.article AND r.parent_id = c.id AND r.state = 'published'
  )))`;

  function replyQuery(article: string, parent: string, cursor?: Cursor, limit = REPLY_PAGE_SIZE) {
    const page = cursor ? 'AND (created_s, id) > (?, ?)' : '';
    return query(`SELECT * FROM comments WHERE article = ? AND parent_id = ? AND state = 'published'
      ${page} ORDER BY created_s, id LIMIT ?`, article, parent, ...(cursor ? [cursor.at, cursor.id] : []), limit);
  }

  return {
    async list(article: string, cursor?: Cursor, parent?: string): Promise<CommentPage | null> {
      if (parent) {
        const root = await query(`SELECT id FROM comments c WHERE article = ? AND id = ?
          AND parent_id IS NULL AND ${visibleRoot}`, article, parent).first<{ id: string }>();
        if (!root) return null;
        const { results } = await replyQuery(article, parent, cursor, REPLY_PAGE_SIZE + 1).all<CommentRow>();
        const rows = results.slice(0, REPLY_PAGE_SIZE);
        return { items: rows.map((row) => publicComment(row)), nextCursor: results.length > REPLY_PAGE_SIZE ? cursorFor(rows.at(-1)) : null };
      }

      const page = cursor ? 'AND (created_s, id) < (?, ?)' : '';
      const { results } = await query(`SELECT * FROM comments c WHERE article = ? AND parent_id IS NULL
        AND ${visibleRoot} ${page} ORDER BY created_s DESC, id DESC LIMIT ?`,
        article, ...(cursor ? [cursor.at, cursor.id] : []), ROOT_LIMIT + 1).all<CommentRow>();
      const rows = results.slice(0, ROOT_LIMIT);
      const replies = rows.length ? await db.batch<CommentRow>(rows.map((row) => replyQuery(article, row.id))) : [];
      return {
        items: rows.map((row, i) => publicComment(row, replies[i]?.results.map((reply) => publicComment(reply)))),
        nextCursor: results.length > ROOT_LIMIT ? cursorFor(rows.at(-1)) : null,
      };
    },

    receipt(requestTag: string, at: number) {
      return query('SELECT id, payload_tag, accepted_state FROM comment_guard WHERE request_tag = ? AND at_s > ?',
        requestTag, at - GUARD_TTL).first<Receipt>();
    },

    current,

    async cleanup(at: number) {
      await db.batch([
        query('DELETE FROM comment_guard WHERE at_s <= ?', at - GUARD_TTL),
        query("DELETE FROM comments WHERE state = 'pending' AND created_s <= ?", at - PENDING_TTL),
      ]);
    },

    async submit(item: Submission) {
      const { id, article, parentId, nick, body, state, at, ipTag, requestTag, contentTag, proofTag, payloadTag } = item;
      const [, inserted] = await db.batch<CommentRow>([
        query(`INSERT INTO comment_guard (id, ip_tag, at_s, request_tag, content_tag, proof_tag, payload_tag, accepted_state)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM comment_guard WHERE ip_tag = ? AND at_s > ?) < 3
            AND NOT EXISTS (SELECT 1 FROM comment_guard WHERE content_tag = ? AND at_s > ?)
            AND (? IS NULL OR EXISTS (SELECT 1 FROM comments WHERE id = ? AND article = ?
              AND parent_id IS NULL AND state = 'published'))
          ON CONFLICT DO NOTHING`,
          id, ipTag, at, requestTag, contentTag, proofTag, payloadTag, state,
          ipTag, at - RATE_WINDOW, contentTag, at - GUARD_TTL, parentId, parentId, article),
        query(`INSERT INTO comments (id, article, parent_id, nick, body, state, created_s)
          SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM comment_guard WHERE id = ?)
          RETURNING *`, id, article, parentId, nick, body, state, at, id),
      ]);
      return inserted?.results[0];
    },

    async rejection(item: Submission) {
      const { ipTag, contentTag, proofTag, article, parentId, at } = item;
      const row = await query(`SELECT
        (SELECT CASE WHEN COUNT(*) >= 3 THEN MIN(at_s) END FROM comment_guard WHERE ip_tag = ? AND at_s > ?) AS oldest,
        EXISTS (SELECT 1 FROM comment_guard WHERE content_tag = ? AND at_s > ?) AS duplicate,
        EXISTS (SELECT 1 FROM comment_guard WHERE proof_tag = ? AND at_s > ?) AS spent,
        (? IS NULL OR EXISTS (SELECT 1 FROM comments WHERE id = ? AND article = ?
          AND parent_id IS NULL AND state = 'published')) AS valid_parent`,
        ipTag, at - RATE_WINDOW, contentTag, at - GUARD_TTL, proofTag, at - GUARD_TTL, parentId, parentId, article)
        .first<{ oldest: number | null; duplicate: number; spent: number; valid_parent: number }>();
      return {
        validParent: row?.valid_parent === 1,
        spent: row?.spent === 1,
        duplicate: row?.duplicate === 1,
        retryAfter: row?.oldest == null ? 0 : Math.max(1, row.oldest + RATE_WINDOW - at),
      };
    },

    async pending(cursor?: Cursor) {
      const page = cursor ? 'AND (created_s, id) > (?, ?)' : '';
      const { results } = await query(`SELECT * FROM comments WHERE state = 'pending'
        ${page} ORDER BY created_s, id LIMIT ?`, ...(cursor ? [cursor.at, cursor.id] : []), ROOT_LIMIT + 1).all<CommentRow>();
      const rows = results.slice(0, ROOT_LIMIT);
      return {
        items: rows.map((row) => ({ article: row.article, ...publicComment(row) })),
        nextCursor: results.length > ROOT_LIMIT ? cursorFor(rows.at(-1)) : null,
      };
    },

    async moderation(state: AcceptedState, article?: string, cursor?: Cursor) {
      const filter = article ? 'AND article = ?' : '';
      const page = cursor ? 'AND (created_s, id) > (?, ?)' : '';
      const { results } = await query(`SELECT * FROM comments WHERE state = ? ${filter} ${page}
        ORDER BY created_s, id LIMIT ?`, state, ...(article ? [article] : []),
        ...(cursor ? [cursor.at, cursor.id] : []), ROOT_LIMIT + 1).all<CommentRow>();
      const rows = results.slice(0, ROOT_LIMIT);
      return {
        items: rows.map((row) => ({
          id: row.id, article: row.article, state, parentId: row.parent_id, nick: row.nick,
          body: row.body, isOwner: row.is_owner === 1, createdAt: row.created_s * 1000,
        })),
        nextCursor: results.length > ROOT_LIMIT ? cursorFor(rows.at(-1)) : null,
      };
    },

    async approve(id: string) {
      const { results } = await query(`UPDATE comments AS c SET state = 'published'
        WHERE id = ? AND state = 'pending' AND (parent_id IS NULL OR EXISTS (
          SELECT 1 FROM comments p WHERE p.id = c.parent_id AND p.article = c.article
          AND p.parent_id IS NULL AND p.state = 'published'
        )) RETURNING *`, id).all<CommentRow>();
      return results[0];
    },

    async reject(id: string) {
      const { results } = await query("DELETE FROM comments WHERE id = ? AND state = 'pending' RETURNING id", id).all<{ id: string }>();
      return results.length === 1;
    },

    async remove(id: string) {
      const hasReplies = "EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = c.id AND r.state = 'published')";
      const [tombstone, removed] = await db.batch<{ id: string }>([
        query(`UPDATE comments AS c SET nick = '', body = '', state = 'deleted', is_owner = 0
          WHERE id = ? AND ${hasReplies} RETURNING id`, id),
        query(`DELETE FROM comments AS c WHERE id = ? AND NOT ${hasReplies} RETURNING id`, id),
      ]);
      return Boolean(tombstone?.results.length || removed?.results.length);
    },

    async moderationReply(id: string, parentId: string, nick: string, body: string, at: number, payloadHash: string) {
      const prior = await query('SELECT payload_hash FROM admin_reply_requests WHERE id = ?', id)
        .first<{ payload_hash: string }>();
      if (prior) return prior.payload_hash === payloadHash ? 'replayed' : 'conflict';
      const attempt = crypto.randomUUID();
      const [, inserted, receipt] = await db.batch<{ payload_hash: string }>([
        query(`INSERT INTO admin_reply_requests (id, payload_hash, attempt_id)
          SELECT ?, ?, ? WHERE EXISTS (
            SELECT 1 FROM comments WHERE id = ? AND parent_id IS NULL AND state = 'published'
          ) AND NOT EXISTS (SELECT 1 FROM comments WHERE id = ?) ON CONFLICT DO NOTHING`,
          id, payloadHash, attempt, parentId, id),
        ownerReplyQuery(id, parentId, nick, body, at,
          'AND EXISTS (SELECT 1 FROM admin_reply_requests WHERE id = ? AND attempt_id = ?)', id, attempt),
        query('SELECT payload_hash FROM admin_reply_requests WHERE id = ?', id),
      ]);
      if (inserted?.results.length) return 'created';
      const accepted = receipt?.results[0];
      if (accepted) return accepted.payload_hash === payloadHash ? 'replayed' : 'conflict';
      return await current(id) ? 'conflict' : 'invalid_parent';
    },

    async ownerReply(parentId: string, nick: string, body: string, at: number) {
      const { results } = await ownerReplyQuery(crypto.randomUUID(), parentId, nick, body, at).all<CommentRow>();
      return results[0];
    },
  };

  function ownerReplyQuery(id: string, parentId: string, nick: string, body: string, at: number, condition = '', ...values: string[]) {
    return query(`INSERT INTO comments (id, article, parent_id, nick, body, state, is_owner, created_s)
        SELECT ?, article, id, ?, ?, 'published', 1, ? FROM comments
        WHERE id = ? AND parent_id IS NULL AND state = 'published' ${condition} RETURNING *`,
      id, nick, body, at, parentId, ...values);
  }
}

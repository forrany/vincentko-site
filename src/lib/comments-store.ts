export interface Comment {
  id: string;
  parentId: string | null;
  author: string;
  body: string;
  createdAt: number;
}

interface CommentsKV {
  get(key: string): Promise<string | null>;
  get<T>(key: string, type: 'json'): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface CommentsStoreEnv {
  COMMENTS_KV?: CommentsKV;
}

const rateWindow = 600;
const maxCommentsPerWindow = 3;

function timestamp(time: number) {
  return String(time).padStart(13, '0');
}

export function createCommentsStore(env?: CommentsStoreEnv) {
  if (!env?.COMMENTS_KV) return;
  const kv = env.COMMENTS_KV;

  async function* commentKeys(slug: string) {
    let cursor: string | undefined;
    do {
      const page = await kv.list({ prefix: `c:${slug}:`, cursor, limit: 100 });
      yield page.keys.map(({ name }) => name);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
  }

  async function findKey(slug: string, id: string) {
    for await (const keys of commentKeys(slug)) {
      const key = keys.find((key) => key.endsWith(`:${id}`));
      if (key) return key;
    }
  }

  return {
    async list(slug: string): Promise<Comment[]> {
      const items: Comment[] = [];
      for await (const keys of commentKeys(slug)) {
        const comments = await Promise.all(keys.map((key) => kv.get<Comment>(key, 'json')));
        for (const comment of comments) {
          if (comment) items.push(comment);
        }
      }
      return items.sort((left, right) => left.createdAt - right.createdAt);
    },

    async get(slug: string, id: string): Promise<Comment | null> {
      const key = await findKey(slug, id);
      return key ? kv.get<Comment>(key, 'json') : null;
    },

    create(slug: string, comment: Comment) {
      const key = `c:${slug}:${timestamp(comment.createdAt)}:${comment.id}`;
      return kv.put(key, JSON.stringify(comment));
    },

    async remove(slug: string, id: string): Promise<boolean> {
      const key = await findKey(slug, id);
      if (!key) return false;
      await kv.delete(key);
      return true;
    },

    getAdminToken() {
      return kv.get('admin:token');
    },

    async reserveRateSlot(ip: string, comment: Comment): Promise<number | undefined> {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const prefix = `rate:${hash}:`;
      let cursor: string | undefined;
      let count = 0;
      do {
        const page = await kv.list({ prefix, cursor, limit: maxCommentsPerWindow });
        count += page.keys.length;
        if (count >= maxCommentsPerWindow) return rateWindow;
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);

      // Each expiring reservation counts for ten minutes without rewriting a shared KV key.
      await kv.put(`${prefix}${timestamp(comment.createdAt)}:${comment.id}`, '1', { expirationTtl: rateWindow });
    },
  };
}

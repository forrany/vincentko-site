import type { Element, Root, RootContent, Text } from 'hast';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { z } from 'zod';
import { INLINE_TAG_CLASS, INLINE_TAG_FORMAT, INLINE_TAG_TOKEN, isInlineTag } from './musing-inline-tag';

export interface MusingItem {
  id: string;
  content: string;
  contentHtml: string;
  createdAt: string;
  updatedAt?: string;
  tags: string[];
  images: string[];
}

export interface MusingsResponse {
  items: MusingItem[];
  fetchedAt: string | null;
  stale: boolean;
  status: 'fresh' | 'cached' | 'fallback' | 'unconfigured';
  page: number;
  size: number;
  hasMore: boolean;
}

export interface KVLike {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const TAG_EXCLUDED_ELEMENTS = new Set(['code', 'pre', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const TAG_PATTERN = new RegExp(String.raw`(?:^|[\s\p{Ps}\p{Pi}、，。；：！？])#(${INLINE_TAG_TOKEN})`, 'gu');

function rehypeInlineTags() {
  function split<T extends RootContent>(node: T): (T | Element | Text)[] {
    if (node.type === 'element' && !TAG_EXCLUDED_ELEMENTS.has(node.tagName)) {
      node.children = node.children.flatMap(split);
    }
    if (node.type !== 'text') return [node];
    const parts: (Element | Text)[] = [];
    let from = 0;
    for (const match of node.value.matchAll(TAG_PATTERN)) {
      const tag = match[1];
      if (!tag || !isInlineTag(tag)) continue;
      const start = match.index + match[0].length - tag.length - 1;
      if (from < start) parts.push({ type: 'text', value: node.value.slice(from, start) });
      parts.push({
        type: 'element',
        tagName: 'span',
        properties: { className: [INLINE_TAG_CLASS], dataTag: tag },
        children: [{ type: 'text', value: `#${tag}` }],
      });
      from = start + tag.length + 1;
    }
    if (from === 0) return [node];
    if (from < node.value.length) parts.push({ type: 'text', value: node.value.slice(from) });
    return parts;
  }
  return (tree: Root) => { tree.children = tree.children.flatMap(split); };
}

function rehypeRemoveEmptyParagraphs() {
  function keep(node: RootContent): boolean {
    if (node.type !== 'element') return true;
    node.children = node.children.filter(keep);
    return node.tagName !== 'p' || node.children.some((child) =>
      child.type === 'element' || (child.type === 'text' && child.value.trim() !== ''),
    );
  }
  return (tree: Root) => { tree.children = tree.children.filter(keep); };
}

const markdown = unified()
  .use(remarkParse)
  .use(remarkGfm)
  // Never parse raw upstream HTML, even if it appears inside a Markdown paragraph.
  .use(remarkRehype)
  .use(rehypeInlineTags)
  .use(rehypeSanitize, {
    tagNames: [
      'p', 'strong', 'em', 'code', 'pre', 'a', 'ul', 'ol', 'li', 'blockquote', 'br', 'del',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'span',
    ],
    attributes: {
      a: ['href', 'title'],
      ol: ['start'],
      span: [['className', INLINE_TAG_CLASS], ['dataTag', INLINE_TAG_FORMAT]],
    },
    protocols: { href: ['http', 'https', 'mailto'] },
    required: { a: { rel: ['noopener', 'noreferrer'] } },
  })
  .use(rehypeRemoveEmptyParagraphs)
  .use(rehypeStringify);

export function renderSafeMusingMarkdown(source: string): string {
  return String(markdown.processSync(source));
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isoDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function externalImageUrl(value: unknown, upstreamOrigin?: string): string | undefined {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.origin !== upstreamOrigin && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // An invalid attachment URL should not drop the note.
  }
}

function noteArray(payload: unknown): unknown[] | undefined {
  if (Array.isArray(payload)) return payload;
  const data = record(payload)?.data;
  return Array.isArray(data) ? data : undefined;
}

export function normalizeBlinkoNotes(rawPayload: unknown, baseUrl?: string): MusingItem[] {
  let upstreamOrigin: string | undefined;
  try {
    if (baseUrl) upstreamOrigin = new URL(baseUrl).origin;
  } catch {
    // A malformed base URL cannot be used as an attachment origin.
  }
  const items: MusingItem[] = [];
  for (const raw of noteArray(rawPayload) ?? []) {
    const note = record(raw);
    if (!note || note.isShare === false || note.isRecycle === true || note.sharePassword) continue;
    // public-list returns an integer type. Only 0 (Blinko) is a musing.
    if (note.type !== 0) continue;
    const { id, content } = note;
    const createdAt = isoDate(note.createdAt);
    if (
      !((typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isSafeInteger(id)))
      || typeof content !== 'string' || !createdAt
    ) continue;
    const updatedAt = isoDate(note.updatedAt);
    const tags = new Set<string>();
    for (const rawTag of list(note.tags)) {
      const tag = record(rawTag);
      const name = typeof rawTag === 'string' ? rawTag : (record(tag?.tag)?.name ?? tag?.name);
      if (typeof name === 'string' && name.trim()) tags.add(name.trim());
    }
    const images = new Set<string>();
    for (const rawAttachment of list(note.attachments)) {
      const attachment = record(rawAttachment);
      if (typeof attachment?.type !== 'string' || !attachment.type.startsWith('image/') || attachment.sharePassword) continue;
      const url = externalImageUrl(attachment.path, upstreamOrigin);
      if (url) images.add(url);
    }
    items.push({
      id: String(id),
      content,
      contentHtml: renderSafeMusingMarkdown(content),
      createdAt,
      ...(updatedAt ? { updatedAt } : {}),
      tags: [...tags],
      images: [...images],
    });
  }
  return items;
}

const snapshotSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    content: z.string(),
    contentHtml: z.string(),
    createdAt: z.string(),
    updatedAt: z.string().optional(),
    tags: z.array(z.string()),
    images: z.array(z.string()),
  })),
  fetchedAt: z.string().datetime(),
  hasMore: z.boolean(),
});

interface MusingsParams {
  page: number;
  size: number;
  baseUrl?: string;
  token?: string;
  kv?: KVLike;
  waitUntil?: (promise: Promise<unknown>) => void;
  fetcher?: typeof fetch;
  now?: () => number;
  softTtlMs?: number;
  timeoutMs?: number;
}

export async function fetchMusingsWithCache({
  page,
  size,
  baseUrl,
  token,
  kv,
  waitUntil,
  fetcher = fetch,
  now = Date.now,
  softTtlMs = 300_000,
  timeoutMs = 4_000,
}: MusingsParams): Promise<MusingsResponse> {
  page = Number.isFinite(page) ? Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(page))) : 1;
  size = Number.isFinite(size) ? Math.max(1, Math.min(50, Math.trunc(size))) : 20;
  const pagination = { page, size };
  const empty = { items: [], fetchedAt: null, hasMore: false };
  if (!baseUrl?.trim()) return { ...empty, ...pagination, stale: false, status: 'unconfigured' };

  // Pre-v4 snapshots can contain long notes and lack the type needed to filter them.
  const key = `musings:v4:${page}:${size}`;
  let cached: z.infer<typeof snapshotSchema> | undefined;
  try {
    const parsed = snapshotSchema.safeParse(await kv?.get(key, 'json'));
    if (parsed.success) cached = parsed.data;
  } catch {
    // KV is optional. If it cannot be read, try the upstream directly.
  }

  const endpointBase = baseUrl.trim().replace(/\/+$/, '');
  if (cached) {
    const result = { ...cached, ...pagination, stale: false, status: 'cached' } as const;
    if (now() - Date.parse(cached.fetchedAt) < softTtlMs) return result;
    if (waitUntil) {
      waitUntil(refresh().then(() => undefined, () => undefined));
      return result;
    }
  }

  try {
    return { ...await refresh(), ...pagination, stale: false, status: 'fresh' };
  } catch {
    return { ...(cached ?? empty), ...pagination, stale: true, status: 'fallback' };
  }

  async function refresh(): Promise<z.infer<typeof snapshotSchema>> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Blinko request timed out'));
      }, timeoutMs);
    });
    const load = async () => {
      const response = await fetcher(`${endpointBase}/api/v1/note/public-list`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        // public-list accepts only page, size and searchText, not the private list's type filter.
        body: JSON.stringify({ page, size, searchText: '' }),
        signal: controller.signal,
        // Older Workers reject 'error' before sending the request. Never follow a redirect.
        redirect: 'manual',
      });
      if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
        throw new Error('Blinko request redirected');
      }
      if (!response.ok) throw new Error('Blinko request failed');
      const notes = noteArray(await response.json());
      if (!notes) throw new Error('Invalid Blinko response');
      return notes;
    };
    let fresh: z.infer<typeof snapshotSchema>;
    try {
      const notes = await Promise.race([load(), deadline]);
      fresh = {
        items: normalizeBlinkoNotes(notes, endpointBase),
        fetchedAt: new Date(now()).toISOString(),
        // A full raw page can have a successor even if none of its notes are musings.
        hasMore: notes.length >= size,
      };
    } finally {
      clearTimeout(timer);
    }

    try {
      // No hard TTL, so the last good snapshot remains available during long outages.
      await kv?.put(key, JSON.stringify(fresh));
    } catch {
      // A KV write failure does not invalidate the upstream response.
    }
    return fresh;
  }
}

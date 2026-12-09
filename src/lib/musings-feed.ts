/**
 * State and data helpers for the musings island (`MusingsFeed.tsx`).
 *
 *   loading ─┬─ loaded (items) ─────────────▶ ready   (+ stale banner if served from cache)
 *            ├─ loaded (no items, fresh) ───▶ empty
 *            ├─ loaded (unconfigured) ──────▶ unconfigured
 *            └─ loaded (fallback, no items) or request failed ─▶ degraded (retry)
 *
 *   ready ── request-more ─▶ loadingMore ─┬─ loaded-more ─▶ ready (merged)
 *                                         └─ failed-more ─▶ ready + loadMoreError (retry)
 */
import type { MusingItem, MusingsResponse } from './blinko';
import { formatIsoDateTime, SITE_TIME_ZONE } from './text';

export type { MusingItem };

/** `/api/musings` payload. `degraded` is optional forward compatibility. */
export interface MusingsPayload extends MusingsResponse {
  degraded?: boolean;
}

export type MusingsFeedStatus = 'loading' | 'ready' | 'empty' | 'unconfigured' | 'degraded';

export interface MusingsFeedState {
  status: MusingsFeedStatus;
  items: MusingItem[];
  /** Last page merged into `items` (0 before the first load). */
  page: number;
  size: number;
  hasMore: boolean;
  /** At least one loaded page came from the last good snapshot, not from Blinko. */
  stale: boolean;
  /** When the oldest page on screen was fetched from Blinko. */
  fetchedAt: string | null;
  loadingMore: boolean;
  loadMoreError: boolean;
  activeTag: string | null;
}

export type MusingsFeedAction =
  | { type: 'request' }
  | { type: 'loaded'; payload: MusingsPayload }
  | { type: 'failed' }
  | { type: 'request-more' }
  | { type: 'loaded-more'; payload: MusingsPayload }
  | { type: 'failed-more' }
  | { type: 'select-tag'; tag: string | null };

export function createMusingsFeedState(size = 20): MusingsFeedState {
  return {
    status: 'loading',
    items: [],
    page: 0,
    size,
    hasMore: false,
    stale: false,
    fetchedAt: null,
    loadingMore: false,
    loadMoreError: false,
    activeTag: null,
  };
}

/** A payload that could not deliver content: upstream down and nothing cached. */
export function isDegradedPayload(payload: MusingsPayload): boolean {
  return payload.items.length === 0
    && (payload.degraded === true || (payload.status === 'fallback' && !payload.fetchedAt));
}

function isServedFromCache(payload: MusingsPayload): boolean {
  return payload.stale || payload.degraded === true || payload.status === 'fallback';
}

function isUsableSnapshot(payload: MusingsPayload): boolean {
  return (payload.status === 'fresh' || payload.status === 'cached') && !isServedFromCache(payload);
}

function isOlderSnapshot(incoming: string | null, current: string | null): boolean {
  return !!current && (!incoming || Date.parse(incoming) < Date.parse(current));
}

function olderTimestamp(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

export function musingsFeedReducer(state: MusingsFeedState, action: MusingsFeedAction): MusingsFeedState {
  switch (action.type) {
    case 'request':
      return { ...createMusingsFeedState(state.size), activeTag: state.activeTag };

    case 'loaded': {
      const { payload } = action;
      // Revalidation must not replace a list the reader has started paging.
      if (state.page > 1 || state.loadingMore) return state;
      if ((state.status === 'ready' || state.status === 'empty')
        && (!isUsableSnapshot(payload) || isOlderSnapshot(payload.fetchedAt, state.fetchedAt))) {
        return state;
      }
      const base = {
        ...state,
        page: payload.page,
        hasMore: payload.hasMore,
        stale: isServedFromCache(payload),
        fetchedAt: payload.fetchedAt,
        loadingMore: false,
        loadMoreError: false,
      };
      if (payload.status === 'unconfigured') return { ...base, status: 'unconfigured', items: [], hasMore: false };
      if (isDegradedPayload(payload)) return { ...base, status: 'degraded', items: [], hasMore: false };
      const items = mergeMusings([], payload.items);
      if (items.length === 0 && !payload.hasMore) return { ...base, status: 'empty', items };
      return { ...base, status: 'ready', items, activeTag: keepTag(state.activeTag, items) };
    }

    case 'failed':
      if (state.status === 'ready' || state.status === 'empty') return state;
      return { ...createMusingsFeedState(state.size), status: 'degraded' };

    case 'request-more':
      if (state.status !== 'ready' || !state.hasMore || state.loadingMore) return state;
      return { ...state, loadingMore: true, loadMoreError: false };

    case 'loaded-more': {
      const { payload } = action;
      if (isDegradedPayload(payload) || payload.status === 'unconfigured') {
        return { ...state, loadingMore: false, loadMoreError: true };
      }
      const items = mergeMusings(state.items, payload.items);
      return {
        ...state,
        status: items.length === 0 && !payload.hasMore ? 'empty' : 'ready',
        items,
        page: payload.page,
        // Filtered or overlapping pages can be empty without exhausting Blinko.
        hasMore: payload.hasMore,
        stale: state.stale || isServedFromCache(payload),
        fetchedAt: isServedFromCache(payload) ? olderTimestamp(state.fetchedAt, payload.fetchedAt) : state.fetchedAt,
        loadingMore: false,
        loadMoreError: false,
      };
    }

    case 'failed-more':
      return { ...state, loadingMore: false, loadMoreError: true };

    case 'select-tag': {
      const tag = action.tag && action.tag === state.activeTag ? null : action.tag;
      return { ...state, activeTag: tag };
    }
  }
}

function keepTag(tag: string | null, items: readonly MusingItem[]): string | null {
  return tag && items.some((item) => item.tags.includes(tag)) ? tag : null;
}

/** Appends `incoming` to `existing`, skipping ids already shown (pages can overlap). */
export function mergeMusings(existing: readonly MusingItem[], incoming: readonly MusingItem[]): MusingItem[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

/** Tags across the loaded musings, most used first, then in first-seen order. */
export function collectMusingTags(items: readonly MusingItem[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const tag of new Set(item.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);
}

export function filterMusingsByTag(items: readonly MusingItem[], tag: string | null): MusingItem[] {
  return tag ? items.filter((item) => item.tags.includes(tag)) : [...items];
}

/** `YYYY-MM-DD HH:mm` in Asia/Shanghai; the raw value if it is not a valid date. */
export function formatMusingTime(iso: string, timeZone: string = SITE_TIME_ZONE): string {
  return formatIsoDateTime(new Date(iso), timeZone) ?? iso;
}

// Isolate both HTTP caches and session storage from pre-filter responses.
const MUSINGS_CACHE_VERSION = 4;

export function musingsUrl(page: number, size: number): string {
  return `/api/musings?page=${page}&size=${size}&v=${MUSINGS_CACHE_VERSION}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

function parseItem(value: unknown): MusingItem | null {
  if (!isRecord(value)) return null;
  const { id, content, contentHtml, createdAt, updatedAt, tags, images } = value;
  if (typeof id !== 'string' || typeof content !== 'string' || typeof contentHtml !== 'string') return null;
  if (typeof createdAt !== 'string' || !isStringArray(tags) || !isStringArray(images)) return null;
  return {
    id,
    content,
    contentHtml,
    createdAt,
    ...(typeof updatedAt === 'string' ? { updatedAt } : {}),
    tags,
    images: images.filter((src) => /^https:\/\//i.test(src)),
  };
}

const STATUSES = new Set<MusingsResponse['status']>(['fresh', 'cached', 'fallback', 'unconfigured']);

/**
 * Validates an `/api/musings` body without a schema library (it ships to the
 * browser). Malformed notes are dropped; a malformed envelope returns `null`.
 */
export function parseMusingsPayload(value: unknown): MusingsPayload | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null;
  const { status, page, size, hasMore, stale, fetchedAt, degraded } = value;
  if (typeof status !== 'string' || !STATUSES.has(status as MusingsResponse['status'])) return null;
  if (typeof page !== 'number' || typeof size !== 'number') return null;
  return {
    items: value.items.map(parseItem).filter((item): item is MusingItem => item !== null),
    status: status as MusingsResponse['status'],
    page,
    size,
    hasMore: hasMore === true,
    stale: stale === true,
    fetchedAt: typeof fetchedAt === 'string' ? fetchedAt : null,
    ...(degraded === true ? { degraded: true } : {}),
  };
}

function musingsCacheKey(page: number, size: number): string {
  return `vincentko:musings:v${MUSINGS_CACHE_VERSION}:${page}:${size}`;
}

export function readMusingsCache(page: number, size: number): MusingsPayload | null {
  try {
    const raw = window.sessionStorage.getItem(musingsCacheKey(page, size));
    const payload = raw ? parseMusingsPayload(JSON.parse(raw)) : null;
    return payload?.page === page && payload.size === size && isUsableSnapshot(payload) ? payload : null;
  } catch {
    // Storage can be unavailable during SSR or blocked in the browser.
    return null;
  }
}

export function writeMusingsCache(payload: MusingsPayload): void {
  if (!isUsableSnapshot(payload)) return;
  const current = readMusingsCache(payload.page, payload.size);
  if (current && isOlderSnapshot(payload.fetchedAt, current.fetchedAt)) return;
  try {
    window.sessionStorage.setItem(musingsCacheKey(payload.page, payload.size), JSON.stringify(payload));
  } catch {
    // Private browsing and quota failures must not affect the feed.
  }
}

export class MusingsRequestError extends Error {
  constructor(
    readonly reason: 'http' | 'network' | 'format' | 'timeout',
    readonly status?: number
  ) {
    super(`Musings request failed: ${reason}${status ? ` ${status}` : ''}`);
    this.name = 'MusingsRequestError';
  }
}

export interface FetchMusingsOptions {
  fetcher?: typeof fetch;
  /** Client-side budget; the endpoint itself gives up on Blinko after 4 s. */
  timeoutMs?: number;
}

export async function fetchMusingsPage(
  page: number,
  size: number,
  { fetcher = fetch, timeoutMs = 8_000 }: FetchMusingsOptions = {}
): Promise<MusingsPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetcher(musingsUrl(page, size), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw new MusingsRequestError(controller.signal.aborted ? 'timeout' : 'network');
  }
  try {
    if (!response.ok) throw new MusingsRequestError('http', response.status);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new MusingsRequestError(controller.signal.aborted ? 'timeout' : 'format');
    }
    const payload = parseMusingsPayload(body);
    if (!payload) throw new MusingsRequestError('format');
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

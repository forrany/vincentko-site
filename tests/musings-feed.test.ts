import { describe, expect, it, vi } from 'vitest';
import {
  MusingsRequestError,
  collectMusingTags,
  createMusingsFeedState,
  fetchMusingsPage,
  filterMusingsByTag,
  formatMusingTime,
  isDegradedPayload,
  mergeMusings,
  musingsFeedReducer,
  musingsUrl,
  parseMusingsPayload,
  type MusingItem,
  type MusingsFeedAction,
  type MusingsFeedState,
  type MusingsPayload,
} from '../src/lib/musings-feed';

const image = 'https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/demo.png';

function item(id: string, tags: string[] = [], extra: Partial<MusingItem> = {}): MusingItem {
  return {
    id,
    content: `note ${id}`,
    contentHtml: `<p>note ${id}</p>`,
    createdAt: '2026-12-08T06:30:00.000Z',
    tags,
    images: [],
    ...extra,
  };
}

function payload(items: MusingItem[], extra: Partial<MusingsPayload> = {}): MusingsPayload {
  return {
    items,
    fetchedAt: '2026-12-08T07:00:00.000Z',
    stale: false,
    status: 'fresh',
    page: 1,
    size: 2,
    hasMore: false,
    ...extra,
  };
}

const run = (actions: MusingsFeedAction[], state: MusingsFeedState = createMusingsFeedState(2)) =>
  actions.reduce(musingsFeedReducer, state);

describe('musings feed states', () => {
  it('starts loading', () => {
    expect(createMusingsFeedState(20)).toMatchObject({ status: 'loading', items: [], page: 0, size: 20 });
  });

  it('shows fresh items with pagination', () => {
    const state = run([{ type: 'loaded', payload: payload([item('1'), item('2')], { hasMore: true }) }]);
    expect(state).toMatchObject({ status: 'ready', page: 1, hasMore: true, stale: false });
    expect(state.items.map(({ id }) => id)).toEqual(['1', '2']);
  });

  it('marks cached-fallback items as stale but still shows them', () => {
    const state = run([
      { type: 'loaded', payload: payload([item('1')], { stale: true, status: 'fallback', fetchedAt: '2026-12-08T01:00:00.000Z' }) },
    ]);
    expect(state).toMatchObject({ status: 'ready', stale: true, fetchedAt: '2026-12-08T01:00:00.000Z' });
  });

  it('treats an upstream failure with nothing cached as degraded', () => {
    const fallback = payload([], { stale: true, status: 'fallback', fetchedAt: null });
    expect(isDegradedPayload(fallback)).toBe(true);
    expect(run([{ type: 'loaded', payload: fallback }])).toMatchObject({ status: 'degraded', items: [], hasMore: false });
  });

  it('honours an explicit degraded flag, keeping any items it still carries', () => {
    expect(run([{ type: 'loaded', payload: payload([], { degraded: true }) }]).status).toBe('degraded');
    expect(run([{ type: 'loaded', payload: payload([item('1')], { degraded: true }) }])).toMatchObject({
      status: 'ready',
      stale: true,
    });
  });

  it('goes degraded when the request itself fails, and back to loading on retry', () => {
    const failed = run([{ type: 'failed' }]);
    expect(failed.status).toBe('degraded');
    const retried = musingsFeedReducer(failed, { type: 'request' });
    expect(retried.status).toBe('loading');
    expect(musingsFeedReducer(retried, { type: 'loaded', payload: payload([item('1')]) }).status).toBe('ready');
  });

  it('distinguishes an empty feed from an unconfigured one', () => {
    expect(run([{ type: 'loaded', payload: payload([]) }]).status).toBe('empty');
    expect(run([{ type: 'loaded', payload: payload([], { status: 'unconfigured', fetchedAt: null }) }]).status).toBe(
      'unconfigured'
    );
  });

  it.each(['fresh', 'fallback'] as const)('can continue from an empty %s page with more upstream pages', (status) => {
    const state = run([{ type: 'loaded', payload: payload([], {
      status, fetchedAt: '2026-12-08T01:00:00.000Z', hasMore: true,
    }) }]);
    expect(state).toMatchObject({ status: 'ready', items: [], page: 1, hasMore: true });
    expect(musingsFeedReducer(state, { type: 'request-more' }).loadingMore).toBe(true);
  });
});

describe('load more', () => {
  const first = run([{ type: 'loaded', payload: payload([item('1'), item('2')], { hasMore: true }) }]);

  it('appends the next page and drops ids already shown', () => {
    const loading = musingsFeedReducer(first, { type: 'request-more' });
    expect(loading.loadingMore).toBe(true);
    const next = musingsFeedReducer(loading, {
      type: 'loaded-more',
      payload: payload([item('2'), item('3')], { page: 2, hasMore: true }),
    });
    expect(next.items.map(({ id }) => id)).toEqual(['1', '2', '3']);
    expect(next).toMatchObject({ page: 2, hasMore: true, loadingMore: false, loadMoreError: false });
  });

  it('preserves continuation on a page that adds only duplicates', () => {
    const next = run(
      [{ type: 'request-more' }, { type: 'loaded-more', payload: payload([item('1')], { page: 2, hasMore: true }) }],
      first
    );
    expect(next).toMatchObject({ page: 2, hasMore: true, items: first.items });
  });

  it('shows the empty state only after exhausting pages with no flash notes', () => {
    const state = run([
      { type: 'loaded', payload: payload([], { hasMore: true }) },
      { type: 'request-more' },
      { type: 'loaded-more', payload: payload([], { page: 2 }) },
    ]);
    expect(state).toMatchObject({ status: 'empty', items: [], page: 2, hasMore: false });
  });

  it('ignores load-more while busy, finished or not ready', () => {
    const busy = musingsFeedReducer(first, { type: 'request-more' });
    expect(musingsFeedReducer(busy, { type: 'request-more' })).toBe(busy);
    const done = run([{ type: 'loaded', payload: payload([item('1')]) }]);
    expect(musingsFeedReducer(done, { type: 'request-more' })).toBe(done);
    const loading = createMusingsFeedState();
    expect(musingsFeedReducer(loading, { type: 'request-more' })).toBe(loading);
  });

  it('keeps the loaded items and offers a retry when the next page fails', () => {
    for (const action of [
      { type: 'failed-more' },
      { type: 'loaded-more', payload: payload([], { page: 2, status: 'fallback', stale: true, fetchedAt: null }) },
    ] satisfies MusingsFeedAction[]) {
      const failed = run([{ type: 'request-more' }, action], first);
      expect(failed).toMatchObject({ status: 'ready', loadingMore: false, loadMoreError: true, hasMore: true });
      expect(failed.items).toHaveLength(2);
    }
  });

  it('flags the feed stale when a later page comes from the cache, keeping the oldest timestamp', () => {
    const next = run(
      [
        { type: 'request-more' },
        {
          type: 'loaded-more',
          payload: payload([item('3')], { page: 2, stale: true, status: 'fallback', fetchedAt: '2026-12-07T23:00:00.000Z' }),
        },
      ],
      first
    );
    expect(next).toMatchObject({ stale: true, fetchedAt: '2026-12-07T23:00:00.000Z' });
  });
});

describe('tag filter', () => {
  const items = [item('1', ['读书', '日常']), item('2', ['日常']), item('3', [])];

  it('collects tags by frequency', () => {
    expect(collectMusingTags(items)).toEqual([
      { tag: '日常', count: 2 },
      { tag: '读书', count: 1 },
    ]);
  });

  it('filters loaded items by one tag, or shows all', () => {
    expect(filterMusingsByTag(items, '日常').map(({ id }) => id)).toEqual(['1', '2']);
    expect(filterMusingsByTag(items, null)).toHaveLength(3);
  });

  it('toggles the active tag and drops it when a reload no longer has it', () => {
    const ready = run([{ type: 'loaded', payload: payload(items) }]);
    const filtered = musingsFeedReducer(ready, { type: 'select-tag', tag: '读书' });
    expect(filtered.activeTag).toBe('读书');
    expect(musingsFeedReducer(filtered, { type: 'select-tag', tag: '读书' }).activeTag).toBeNull();
    expect(musingsFeedReducer(filtered, { type: 'select-tag', tag: null }).activeTag).toBeNull();

    const reloaded = run([{ type: 'request' }, { type: 'loaded', payload: payload([item('9', ['日常'])]) }], filtered);
    expect(reloaded.activeTag).toBeNull();
  });
});

describe('payload parsing', () => {
  it('accepts the /api/musings contract and drops malformed notes and non-https images', () => {
    const parsed = parseMusingsPayload({
      items: [
        { ...item('1'), images: [image, 'http://insecure.example/a.png', 'javascript:alert(1)'] },
        { id: 2, content: 'bad id' },
      ],
      fetchedAt: null,
      stale: false,
      status: 'cached',
      page: 1,
      size: 20,
      hasMore: true,
    });
    expect(parsed).toMatchObject({ status: 'cached', page: 1, size: 20, hasMore: true, fetchedAt: null });
    expect(parsed?.items).toEqual([{ ...item('1'), images: [image] }]);
  });

  it.each([
    null,
    [],
    { items: 'nope', status: 'fresh', page: 1, size: 1 },
    { items: [], status: 'weird', page: 1, size: 1 },
    { items: [], status: 'fresh', page: '1', size: 1 },
  ])('rejects the malformed envelope %j', (value) => {
    expect(parseMusingsPayload(value)).toBeNull();
  });

  it('formats times in Asia/Shanghai', () => {
    expect(formatMusingTime('2026-12-08T06:30:00.000Z')).toBe('2026-12-08 14:30');
    expect(formatMusingTime('2026-12-31T16:05:00.000Z')).toBe('2027-01-01 00:05');
    expect(formatMusingTime('not a date')).toBe('not a date');
  });
});

describe('fetchMusingsPage', () => {
  it('requests the page and returns the parsed payload', async () => {
    const body = payload([item('1')], { size: 20 });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    await expect(fetchMusingsPage(1, 20, { fetcher })).resolves.toEqual(body);
    expect(fetcher.mock.calls[0]?.[0]).toBe(musingsUrl(1, 20));
    expect(musingsUrl(2, 20)).toBe('/api/musings?page=2&size=20&v=4');
  });

  it.each([
    ['http', () => Promise.resolve(new Response('nope', { status: 502 }))],
    ['format', () => Promise.resolve(new Response('<html>', { status: 200 }))],
    ['format', () => Promise.resolve(Response.json({ hello: 'world' }))],
    ['network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const)('reports %s failures', async (reason, fetcher) => {
    const error = await fetchMusingsPage(1, 20, { fetcher }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MusingsRequestError);
    expect((error as MusingsRequestError).reason).toBe(reason);
  });

  it('gives up after its own timeout', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>().mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          })
      );
      const pending = fetchMusingsPage(1, 20, { fetcher, timeoutMs: 8000 }).catch((caught: unknown) => caught);
      await vi.advanceTimersByTimeAsync(8000);
      const error = await pending;
      expect((error as MusingsRequestError).reason).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('mergeMusings', () => {
  it('keeps order and the first copy of each id', () => {
    const first = item('1', [], { content: 'first' });
    expect(mergeMusings([first], [item('1', [], { content: 'dupe' }), item('2')]).map(({ content }) => content)).toEqual([
      'first',
      'note 2',
    ]);
  });
});

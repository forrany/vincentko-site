// @vitest-environment happy-dom

import { h, hydrate, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import MusingsFeed from '../src/components/MusingsFeed';
import { type MusingsPayload } from '../src/lib/musings-feed';

const cacheKey = 'vincentko:musings:v4:1:3';
const cached = payload('cached note');
const fresh = payload('fresh note', '2026-12-08T07:00:00.000Z');
const root = document.createElement('div');

function payload(text: string, fetchedAt = '2026-12-08T06:00:00.000Z'): MusingsPayload {
  return {
    items: [{
      id: '42', content: text, contentHtml: `<p>${text}<img src="https://example.com/a.png"></p>`,
      tags: [], images: [], createdAt: fetchedAt,
    }],
    status: 'fresh', page: 1, size: 3, hasMore: false, stale: false, fetchedAt,
  };
}

function mount(variant: 'compact' | 'full' = 'compact', options: { size?: number; limit?: number } = {}) {
  act(() => {
    hydrate(h(MusingsFeed, { variant, size: 3, ...options }), root);
  });
}

async function settleRequest(settle: () => void) {
  await act(async () => {
    settle();
    // Allow the fetch continuation and the response body's stream to finish
    // before Preact drains its render queue.
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

afterEach(() => {
  act(() => render(null, root));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it('renders only the first three compact notes while sharing the full 20-item page cache', async () => {
  const page = {
    ...fresh,
    size: 20,
    items: Array.from({ length: 5 }, (_, index) => payload(`flash ${index + 1}`).items[0]!)
      .map((item, index) => ({ ...item, id: String(index + 1) })),
  };
  const sharedKey = 'vincentko:musings:v4:1:20';
  sessionStorage.setItem(sharedKey, JSON.stringify({ ...page, fetchedAt: cached.fetchedAt }));
  const request = Promise.withResolvers<Response>();
  const fetcher = vi.fn<typeof fetch>().mockReturnValue(request.promise);
  vi.stubGlobal('fetch', fetcher);

  mount('compact', { size: 20, limit: 3 });

  const bodies = () => [...root.querySelectorAll('.musing-body')].map((body) => body.textContent);
  expect(bodies()).toEqual(['flash 1', 'flash 2', 'flash 3']);
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/musings?page=1&size=20&v=4');
  await settleRequest(() => request.resolve(Response.json(page)));
  expect(bodies()).toEqual(['flash 1', 'flash 2', 'flash 3']);
  expect(JSON.parse(sessionStorage.getItem(sharedKey) ?? 'null')).toEqual(page);
});

it('hydrates ready from session storage and replaces it in place with newer data', async () => {
  sessionStorage.setItem(cacheKey, JSON.stringify(cached));
  const request = Promise.withResolvers<Response>();
  const fetcher = vi.fn<typeof fetch>().mockReturnValue(request.promise);
  vi.stubGlobal('fetch', fetcher);

  mount();

  expect(root.querySelector('[data-state="ready"] .musing-body')?.innerHTML).toBe('<p>cached note</p>');
  expect(root.querySelector('[data-state="loading"]')).toBeNull();
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/musings?page=1&size=3&v=4');

  await settleRequest(() => request.resolve(Response.json(fresh)));

  expect(root.querySelector('[data-state="ready"] .musing-body')?.innerHTML).toBe('<p>fresh note</p>');
  expect(JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null')).toMatchObject({ fetchedAt: fresh.fetchedAt });
});

it('lets returning readers load more while page one revalidates without losing later notes', async () => {
  sessionStorage.setItem(cacheKey, JSON.stringify({ ...cached, hasMore: true }));
  const firstPage = Promise.withResolvers<Response>();
  const secondPage = payload('second note');
  secondPage.page = 2;
  secondPage.items[0]!.id = '43';
  vi.stubGlobal('fetch', vi.fn<typeof fetch>()
    .mockReturnValueOnce(firstPage.promise)
    .mockResolvedValueOnce(Response.json(secondPage)));

  mount('full');
  await settleRequest(() => root.querySelector<HTMLButtonElement>('.musings-more button')?.click());
  const bodies = () => [...root.querySelectorAll('.musing-body')].map((body) => body.textContent);
  expect(bodies()).toEqual(['cached note', 'second note']);

  await settleRequest(() => firstPage.resolve(Response.json(fresh)));
  expect(bodies()).toEqual(['cached note', 'second note']);
  expect(JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null')).toMatchObject({ fetchedAt: fresh.fetchedAt });
});

it.each(['network error', 'fallback response', 'older CDN response'])(
  'keeps the visible cached note after a %s',
  async (failure) => {
    sessionStorage.setItem(cacheKey, JSON.stringify(fresh));
    const request = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValue(request.promise));

    mount();
    await settleRequest(() => {
      if (failure === 'network error') request.reject(new Error('offline'));
      else request.resolve(Response.json(failure === 'fallback response'
        ? { ...fresh, status: 'fallback', stale: true, items: [] }
        : { ...cached, status: 'cached' }));
    });

    expect(root.querySelector('[data-state="ready"] .musing-body')?.textContent).toBe('fresh note');
    expect(root.querySelector('[data-stale]')).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null')).toEqual(fresh);
  },
);

it.each(['missing', 'legacy', 'malformed', 'wrong page', 'unavailable'])(
  'shows the cold loading skeleton with %s session storage',
  async (mode) => {
    if (mode === 'legacy') sessionStorage.setItem('vincentko:musings:v3:1:3', JSON.stringify(cached));
    if (mode === 'malformed') sessionStorage.setItem(cacheKey, '{');
    if (mode === 'wrong page') sessionStorage.setItem(cacheKey, JSON.stringify({ ...cached, page: 2 }));
    if (mode === 'unavailable') {
      vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('storage denied'); });
    }
    const request = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValue(request.promise));

    mount();
    expect(root.querySelector('[data-state="loading"]')).not.toBeNull();
    await settleRequest(() => request.resolve(Response.json(fresh)));
    expect(root.querySelector('[data-state="ready"] .musing-body')?.textContent).toBe('fresh note');
  },
);

it('keeps loading more available across empty pages until a flash note is found', async () => {
  const firstPage = Promise.withResolvers<Response>();
  const fetcher = vi.fn<typeof fetch>()
    .mockReturnValueOnce(firstPage.promise)
    .mockResolvedValueOnce(Response.json({ ...fresh, page: 2, items: [], hasMore: true }))
    .mockResolvedValueOnce(Response.json({ ...fresh, page: 3 }));
  vi.stubGlobal('fetch', fetcher);
  mount('full');
  await settleRequest(() => firstPage.resolve(Response.json({ ...fresh, items: [], hasMore: true })));

  const more = () => root.querySelector<HTMLButtonElement>('.musings-more button');
  expect(more()).not.toBeNull();
  await settleRequest(() => more()?.click());
  expect(more()).not.toBeNull();
  await settleRequest(() => more()?.click());
  expect(root.querySelector('.musing-body')?.textContent).toBe('fresh note');
  expect(more()).toBeNull();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(
    [1, 2, 3].map((page) => `/api/musings?page=${page}&size=3&v=4`),
  );
});

it('links from an empty compact preview to the full feed when later pages may contain flash notes', async () => {
  const firstPage = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockReturnValueOnce(firstPage.promise));
  mount();
  await settleRequest(() => firstPage.resolve(Response.json({ ...fresh, items: [], hasMore: true })));
  expect(root.querySelector('a[href="/musings"]')?.textContent).toBe('查看全部随想');
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchMusingsWithCache, normalizeBlinkoNotes, renderSafeMusingMarkdown } from '../src/lib/blinko';
import { GET, prerender } from '../src/pages/api/musings';

const baseUrl = 'https://blinko.example';
const publicImage = 'https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/demo.png';
const timestamp = Date.parse('2026-12-08T00:00:00.000Z');
const fetchedAt = new Date(timestamp).toISOString();
const now = () => timestamp + 300_000;
const raw = {
  id: 42, content: '**Hello** #blinko', createdAt: fetchedAt, updatedAt: fetchedAt,
  tags: [{ tag: { name: 'blinko', accountId: 3 } }, 'blinko'],
  attachments: [
    { type: 'image/png', path: publicImage, accountId: 3 },
    { type: 'image/png', path: 'javascript:void(0)' },
    { type: 'application/pdf', path: '/secret.pdf' },
  ],
  account: { password: 'secret' }, password: 'secret', sharePassword: '', isShare: true, isArchived: false,
};
const item = {
  id: '42', content: raw.content, contentHtml: '<p><strong>Hello</strong> #blinko</p>',
  createdAt: fetchedAt, updatedAt: fetchedAt, tags: ['blinko'], images: [publicImage],
};
const snapshot = { items: [item], fetchedAt, hasMore: false };
const params = { page: 1, size: 20, baseUrl, now };

function mockKV(initial?: unknown) {
  const values = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => values.has(key) ? JSON.parse(values.get(key)!) : initial ?? null),
    put: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
  };
}

afterEach(() => vi.useRealTimers());

describe('musings cache', () => {
  it('uses a snapshot strictly younger than five minutes without calling Blinko', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const kv = mockKV(snapshot);
    expect(await fetchMusingsWithCache({ ...params, now: () => now() - 1, kv, fetcher }))
      .toEqual({ ...snapshot, page: 1, size: 20, stale: false, status: 'cached' });
    expect(fetcher).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each([undefined, 'test-token'])('refreshes a five-minute-old snapshot with token %s', async (token) => {
    const kv = mockKV(snapshot);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([raw]));
    const result = await fetchMusingsWithCache({ ...params, kv, fetcher, token, baseUrl: baseUrl + '/' });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(baseUrl + '/api/v1/note/public-list');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('manual');
    expect(JSON.parse(String(init?.body))).toEqual({ page: 1, size: 20, searchText: '' });
    expect(new Headers(init?.headers).get('Authorization')).toBe(token ? 'Bearer test-token' : null);
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    const fresh = { ...snapshot, fetchedAt: new Date(now()).toISOString() };
    expect(result).toEqual({ ...fresh, page: 1, size: 20, stale: false, status: 'fresh' });
    expect(kv.put).toHaveBeenCalledOnce();
    const [key, stored] = kv.put.mock.calls[0]!;
    expect(key).toBe(kv.get.mock.calls[0]?.[0]);
    expect(JSON.parse(stored)).toEqual(fresh);
  });

  it.each([
    ['HTTP 500', () => Promise.resolve(new Response('upstream error', { status: 500 }))],
    ['network failure', () => Promise.reject(new Error('network error'))],
    ['unexpected JSON shape', () => Promise.resolve(Response.json({ error: 'upstream error' }))],
  ])('keeps the last snapshot on %s', async (_label, fetcher) => {
    const kv = mockKV(snapshot);
    expect(await fetchMusingsWithCache({ ...params, kv, fetcher }))
      .toEqual({ ...snapshot, page: 1, size: 20, stale: true, status: 'fallback' });
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each([300, 302, 307, 399])('does not follow or cache an HTTP %i response', async (status) => {
    const kv = mockKV(snapshot);
    const response = Response.json([raw], { status, headers: { Location: 'https://other.example/notes' } });
    const readBody = vi.spyOn(response, 'json');
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);

    expect(await fetchMusingsWithCache({ ...params, kv, fetcher }))
      .toEqual({ ...snapshot, page: 1, size: 20, stale: true, status: 'fallback' });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(readBody).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('rejects an opaque redirect without reading its body or caching it', async () => {
    const kv = mockKV();
    const response = Response.error();
    vi.spyOn(response, 'type', 'get').mockReturnValue('opaqueredirect');
    const readBody = vi.spyOn(response, 'json');
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);

    expect(await fetchMusingsWithCache({ ...params, kv, fetcher }))
      .toEqual({ items: [], fetchedAt: null, page: 1, size: 20, hasMore: false, stale: true, status: 'fallback' });
    expect(readBody).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each(['headers', 'body'])('aborts and falls back after four seconds when waiting for %s', async (phase) => {
    vi.useFakeTimers();
    const pending = new Promise<never>(() => {});
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
      if (phase === 'headers') return pending;
      const response = new Response();
      vi.spyOn(response, 'json').mockReturnValue(pending);
      return response;
    });
    const result = fetchMusingsWithCache({ ...params, kv: mockKV(snapshot), fetcher });
    const settled = vi.fn();
    void result.then(settled);
    await vi.advanceTimersByTimeAsync(3999);
    const signal = fetcher.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(settled).toHaveBeenCalledOnce();
    expect(await result).toEqual({ ...snapshot, page: 1, size: 20, stale: true, status: 'fallback' });
  });

  it('returns an empty fallback on cold startup and upstream failure', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('unavailable'));
    expect(await fetchMusingsWithCache({ ...params, kv: mockKV(), fetcher }))
      .toEqual({ items: [], fetchedAt: null, page: 1, size: 20, hasMore: false, stale: true, status: 'fallback' });
  });

  it('returns an unconfigured response without accessing upstream or KV', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const kv = mockKV(snapshot);
    expect(await fetchMusingsWithCache({ ...params, baseUrl: '  ', kv, fetcher }))
      .toEqual({ items: [], fetchedAt: null, page: 1, size: 20, hasMore: false, stale: false, status: 'unconfigured' });
    expect(kv.get).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('clamps pagination and separates snapshots by page and size', async () => {
    const kv = mockKV();
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([raw]))
      .mockResolvedValueOnce(Response.json([{ ...raw, id: 43 }]))
      .mockResolvedValueOnce(Response.json([]));
    const fetchPage = (page: number, size: number) => fetchMusingsWithCache({ ...params, kv, fetcher, page, size });
    expect(await fetchPage(-2, 0)).toMatchObject({ page: 1, size: 1, hasMore: true });
    expect(await fetchPage(2, 1)).toMatchObject({ page: 2, size: 1, hasMore: true });
    expect(await fetchPage(1, 999)).toMatchObject({ page: 1, size: 50, hasMore: false });
    expect(await fetchPage(1, 1)).toMatchObject({ items: [item], status: 'cached' });
    expect(await fetchPage(2, 1)).toMatchObject({ items: [{ id: '43' }], status: 'cached' });
    expect(await fetchPage(1, 50)).toMatchObject({ items: [], status: 'cached' });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('serves a successful refresh even when KV reads and writes fail', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([raw]));
    const kv = {
      get: vi.fn().mockRejectedValue(new Error('read failed')),
      put: vi.fn().mockRejectedValue(new Error('write failed')),
    };
    expect(await fetchMusingsWithCache({ ...params, kv, fetcher })).toMatchObject({ items: [item], status: 'fresh' });
  });
});

it('allowlists output fields and ignores explicitly unshared, protected or recycled notes', () => {
  expect(normalizeBlinkoNotes([
    raw, { ...raw, isShare: false }, { ...raw, sharePassword: 'secret' }, { ...raw, isRecycle: true }, null, {},
  ], baseUrl)).toEqual([item]);
});

it('keeps section headings separate from the body of shared Blinko notes', () => {
  const content = '# Reading notes\n\nIntro.\n\n## Next chapter\n\n*Summary*.\n\n---';
  expect(normalizeBlinkoNotes({ data: [{ ...raw, content }] }, baseUrl)).toEqual([{
    ...item,
    content,
    contentHtml: '<h1>Reading notes</h1>\n<p>Intro.</p>\n<h2>Next chapter</h2>\n<p><em>Summary</em>.</p>\n<hr>',
  }]);
});

it('drops raw HTML and unsafe links while preserving Markdown and hashtags', () => {
  const html = renderSafeMusingMarkdown([
    '**bold** *emphasis* `code` ~~deleted~~ #tag  ', 'line break', '',
    '[safe](https://example.com) [bad](javascript:void%280%29)', '',
    '<script>ignored</script>', '', '<iframe src="https://example.com"></iframe>', '',
    'text <img src="x" onerror="ignored"> <a onclick="ignored">raw</a>', '',
    '- list', '', '1. ordered', '', '> quote', '', '```js', 'console.log(1)', '```',
  ].join('\n'));
  for (const tag of ['p', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'br', 'del']) {
    expect(html).toMatch(new RegExp(`<${tag}(?: |>)`));
  }
  expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">safe</a>');
  expect(html).toContain('#tag');
  expect(html).not.toMatch(/<script|<iframe|javascript:|onerror|onclick/);
});

it('publishes only independent HTTPS image attachments and ignores legacy KV snapshots', async () => {
  const legacyImage = baseUrl + '/api/file/legacy.png';
  const kv = mockKV();
  await kv.put('musings:v1:1:20', JSON.stringify({
    ...snapshot,
    items: [{ ...item, images: [legacyImage] }],
    fetchedAt: new Date().toISOString(),
  }));
  const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([{
    ...raw,
    attachments: [publicImage, '/api/file/foo.png', baseUrl + '/api/file/bar.png',
      'https://BLINKO.example:443/api/file/baz.png', '//other.example/image.png',
      'http://other.example/image.png'].map((path) => ({ type: 'image/png', path })),
  }]));
  try {
    const response = await GET({
      url: new URL('https://site.example/api/musings'),
      locals: { runtime: { env: { BLINKO_BASE_URL: baseUrl, MUSINGS_KV: kv } } },
    } as unknown as Parameters<typeof GET>[0]);
    const body = await response.text();
    expect(body).not.toContain(baseUrl);
    expect(JSON.parse(body)).toMatchObject({ status: 'fresh', items: [item] });
    expect(upstream).toHaveBeenCalledOnce();
    expect(kv.put.mock.calls.at(-1)?.[0]).toBe('musings:v2:1:20');
    expect(kv.put.mock.calls.at(-1)?.[1]).not.toContain(baseUrl);
  } finally {
    upstream.mockRestore();
  }
});

it('serves a 200 fallback with cache headers and clamped query parameters', async () => {
  const upstream = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('sensitive details'));
  try {
    const response = await GET({
      url: new URL('https://site.example/api/musings?page=-5&size=80'),
      locals: { runtime: { env: { BLINKO_BASE_URL: baseUrl, MUSINGS_KV: mockKV() } } },
    } as unknown as Parameters<typeof GET>[0]);
    expect(prerender).toBe(false);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60, stale-while-revalidate=240');
    expect(await response.json()).toEqual({
      items: [], fetchedAt: null, stale: true, status: 'fallback', page: 1, size: 50, hasMore: false,
    });
  } finally {
    upstream.mockRestore();
  }
});

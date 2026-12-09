import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchMusingsWithCache, normalizeBlinkoNotes, renderSafeMusingMarkdown } from '../src/lib/blinko';
import { GET, prerender } from '../src/pages/api/musings';

const baseUrl = 'https://blinko.example';
const publicImage = 'https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/demo.png';
const timestamp = Date.parse('2026-12-08T00:00:00.000Z');
const fetchedAt = new Date(timestamp).toISOString();
const now = () => timestamp + 300_000;
const raw = {
  id: 42, type: 0, content: '**Hello** #blinko', createdAt: fetchedAt, updatedAt: fetchedAt,
  tags: [{ tag: { name: 'blinko', accountId: 3 } }, 'blinko'],
  attachments: [
    { type: 'image/png', path: publicImage, accountId: 3 },
    { type: 'image/png', path: 'javascript:void(0)' },
    { type: 'application/pdf', path: '/secret.pdf' },
  ],
  account: { password: 'secret' }, password: 'secret', sharePassword: '', isShare: true, isArchived: false,
};
const item = {
  id: '42', content: raw.content,
  contentHtml: '<p><strong>Hello</strong> <span class="musing-inline-tag" data-tag="blinko">#blinko</span></p>',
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
    const waitUntil = vi.fn();
    expect(await fetchMusingsWithCache({ ...params, now: () => now() - 1, kv, fetcher, waitUntil }))
      .toEqual({ ...snapshot, page: 1, size: 20, stale: false, status: 'cached' });
    expect(fetcher).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it('returns an aged snapshot without waiting for Blinko, then refreshes the same KV key', async () => {
    const kv = mockKV(snapshot);
    const upstream = Promise.withResolvers<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValue(upstream.promise);
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();

    expect(await fetchMusingsWithCache({ ...params, kv, fetcher, waitUntil }))
      .toEqual({ ...snapshot, page: 1, size: 20, stale: false, status: 'cached' });
    expect(waitUntil).toHaveBeenCalledOnce();
    expect(kv.put).not.toHaveBeenCalled();

    upstream.resolve(Response.json([{ ...raw, id: 43 }]));
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
    expect(await kv.get('musings:v4:1:20')).toMatchObject({
      items: [{ id: '43' }], fetchedAt: new Date(now()).toISOString(),
    });
  });

  it.each(['upstream', 'KV write'])('keeps the snapshot and settles waitUntil on %s failure', async (phase) => {
    const kv = mockKV(snapshot);
    const fetcher = vi.fn<typeof fetch>();
    if (phase === 'upstream') fetcher.mockRejectedValue(new Error('unavailable'));
    else {
      fetcher.mockResolvedValue(Response.json([]));
      kv.put.mockRejectedValueOnce(new Error('unavailable'));
    }
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();

    expect(await fetchMusingsWithCache({ ...params, kv, fetcher, waitUntil }))
      .toMatchObject({ ...snapshot, status: 'cached', stale: false });
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
    expect(await kv.get('musings:v4:1:20')).toEqual(snapshot);
  });

  it.each([undefined, 'test-token'])('refreshes a five-minute-old snapshot with token %s', async (token) => {
    const kv = mockKV(snapshot);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([raw, { ...raw, id: 43, type: 1 }]));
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

  it.each([5, 20])('uses raw page boundaries for size %i even when all notes are filtered', async (size) => {
    const kv = mockKV();
    const longNotes = Array.from({ length: size }, (_, i) => ({ ...raw, id: 100 + i, type: 1 }));
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ data: [raw, ...longNotes.slice(1)] }))
      .mockResolvedValueOnce(Response.json(longNotes))
      .mockResolvedValueOnce(Response.json([{ ...raw, id: 43 }, longNotes[0]]));
    const fetchPage = (page: number) => fetchMusingsWithCache({ ...params, kv, fetcher, page, size });

    expect(await fetchPage(1)).toMatchObject({ items: [item], page: 1, size, hasMore: true });
    expect(await fetchPage(2)).toMatchObject({ items: [], page: 2, size, hasMore: true });
    expect(await fetchPage(3)).toMatchObject({ items: [{ id: '43' }], page: 3, size, hasMore: false });
    expect(await fetchPage(2)).toMatchObject({ status: 'cached', items: [], page: 2, size, hasMore: true });
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual(
      [1, 2, 3].map((page) => ({ page, size, searchText: '' })),
    );
  });

  it('never falls back to a pre-filter KV snapshot during a timeout', async () => {
    vi.useFakeTimers();
    const kv = mockKV();
    await kv.put('musings:v3:1:20', JSON.stringify({
      ...snapshot,
      items: [{ ...item, content: 'old long note' }],
      fetchedAt: new Date(now()).toISOString(),
    }));
    const fetcher = vi.fn<typeof fetch>().mockReturnValue(new Promise<never>(() => {}));
    const result = fetchMusingsWithCache({ ...params, kv, fetcher });

    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toMatchObject({ status: 'fallback', stale: true, items: [], hasMore: false });
    expect(kv.get).toHaveBeenCalledWith('musings:v4:1:20', 'json');
  });

  it('caches only sanitized flash-note output from a mixed response', async () => {
    const kv = mockKV();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([
      { ...raw, content: 'Flash <img src="x" onerror="ignored"> **note**' },
      { ...raw, id: 43, type: 1, content: 'Long note' },
    ]));
    const first = await fetchMusingsWithCache({ ...params, kv, fetcher });
    const next = await fetchMusingsWithCache({ ...params, kv, fetcher });

    expect(first.items).toEqual([{ ...item,
      content: 'Flash <img src="x" onerror="ignored"> **note**',
      contentHtml: '<p>Flash  <strong>note</strong></p>',
    }]);
    expect(next).toEqual({ ...first, status: 'cached' });
    expect(fetcher).toHaveBeenCalledOnce();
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

it('publishes only numeric type 0, excluding long notes and unclassified records', () => {
  const { type: _type, ...withoutType } = raw;
  expect(normalizeBlinkoNotes([
    raw,
    { ...raw, id: 43, type: 1 },
    { ...raw, id: 44, type: 2 },
    { ...raw, id: 45, type: '0' },
    { ...withoutType, id: 46 },
    { ...raw, id: 47, type: null },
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

it('renders Unicode, hierarchical and punctuation-delimited tags as inline badges', () => {
  const tag = (name: string) => `<span class="musing-inline-tag" data-tag="${name}">#${name}</span>`;
  expect(renderSafeMusingMarkdown('#个人工作台 #工作流 #AI/API，试试（#摘抄/诗韵）吧。'))
    .toBe(`<p>${tag('个人工作台')} ${tag('工作流')} ${tag('AI/API')}，试试（${tag('摘抄/诗韵')}）吧。</p>`);
});

it('leaves hashtags in headings, code, links, words, URLs, colors and numeric references alone', () => {
  const source = [
    '## Heading #标题', '',
    '`#代码` [#链接](https://example.com/#fragment) https://example.com/#fragment',
    'issue#word #fff #abcd #0E412A #1a2b3c #aabbccdd #1 #2025', '',
    '```', '#代码', '```',
  ].join('\n');
  const html = renderSafeMusingMarkdown(source);
  expect(html).not.toContain('musing-inline-tag');
  expect(html).toContain('<h2>Heading #标题</h2>');
  expect(html).toContain('<code>#代码</code>');
  expect(html).toContain('>#链接</a>');
});

it('drops image-only paragraphs and never trusts raw span attributes', () => {
  expect(renderSafeMusingMarkdown('![demo](https://example.com/a.png)\n\nNext')).not.toContain('<p></p>');
  expect(renderSafeMusingMarkdown('![demo](https://example.com/a.png)')).toBe('');
  expect(renderSafeMusingMarkdown('Text <span class="musing-inline-tag" data-tag="untrusted" style="color:red">raw</span>'))
    .toBe('<p>Text raw</p>');
});

it('publishes only independent HTTPS image attachments and ignores legacy KV snapshots', async () => {
  const legacyImage = baseUrl + '/api/file/legacy.png';
  const kv = mockKV();
  await kv.put('musings:v2:1:20', JSON.stringify({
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
    expect(kv.put.mock.calls.at(-1)?.[0]).toBe('musings:v4:1:20');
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
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=120, s-maxage=300, stale-while-revalidate=3600');
    expect(await response.json()).toEqual({
      items: [], fetchedAt: null, stale: true, status: 'fallback', page: 1, size: 50, hasMore: false,
    });
  } finally {
    upstream.mockRestore();
  }
});

it('binds the Cloudflare runtime context when scheduling an API refresh', async () => {
  const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([]));
  const ctx = {
    pending: [] as Promise<unknown>[],
    waitUntil(this: { pending: Promise<unknown>[] }, promise: Promise<unknown>) {
      this.pending.push(promise);
    },
  };
  const kv = mockKV({ ...snapshot, fetchedAt: '2020-01-01T00:00:00.000Z' });
  try {
    const response = await GET({
      url: new URL('https://site.example/api/musings'),
      locals: { runtime: { env: { BLINKO_BASE_URL: baseUrl, MUSINGS_KV: kv }, ctx } },
    } as unknown as Parameters<typeof GET>[0]);
    expect(await response.json()).toMatchObject({ status: 'cached', items: [item] });
    expect(ctx.pending).toHaveLength(1);
    await Promise.all(ctx.pending);
    expect(await kv.get('musings:v4:1:20')).toMatchObject({ items: [] });
  } finally {
    upstream.mockRestore();
  }
});

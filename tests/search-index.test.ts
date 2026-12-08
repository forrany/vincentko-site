import { describe, it, expect } from 'vitest';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';
import {
  buildSearchIndex,
  filterSearchEntries,
  getMatchContext,
  highlightSegments,
  loadSearchIndex,
  DEFAULT_SEARCH_LIMIT,
  SEARCH_SUMMARY_MAX_LENGTH,
  type SearchEntry,
} from '../src/lib/search';

/** Fixtures go through the real Zod schemas so they match `getCollection()` output. */
const post = (frontmatter: Record<string, unknown>, body = '') => ({
  data: postFrontmatterSchema.parse(frontmatter),
  body,
});

const work = (frontmatter: Record<string, unknown>, body = '') => ({
  data: workFrontmatterSchema.parse(frontmatter),
  body,
});

const weaver = work({
  title: 'Weaver',
  slug: 'weaver',
  tagline: 'Chrome 新标签页工作空间',
  group: 'product-fde',
  statusBadge: 'Chrome 扩展 · 已上架',
  featured: true,
  featuredOrder: 1,
  links: [{ label: '官网', url: 'https://weavertab.work', primary: true }],
  techStack: ['TypeScript', 'Chrome Extension', 'Supabase'],
  publishedAt: '2026-11-18',
});

const ollama = work({
  title: 'Awesome-Ollama-Server',
  slug: 'awesome-ollama-server',
  tagline: '开源的 Ollama 服务监控与可用性检测面板',
  group: 'open-source',
  statusBadge: '开源项目',
  featured: true,
  featuredOrder: 3,
  links: [{ label: 'GitHub', url: 'https://github.com/forrany/Awesome-Ollama-Server' }],
  techStack: ['Next.js', 'Ollama'],
  publishedAt: '2025-03-01',
});

const waffo = post({
  title: 'Waffo 支付复盘',
  slug: 'waffo-payment-retro',
  publishedAt: '2026-12-08',
  summary: '支付渠道接入、风控与退款的取舍。',
  tags: ['Weaver', '支付'],
});

const migrationNotes = post({
  title: 'Halo Migration Notes',
  slug: 'halo-migration',
  publishedAt: '2026-10-05',
  lang: 'en',
  summary: 'How 300 Halo posts moved to Astro without breaking a single URL.',
  tags: ['Astro', 'Migration'],
});

const secretDraft = post({
  title: '还没写完的草稿',
  slug: 'secret-draft',
  publishedAt: '2026-12-01',
  summary: '不应该出现在公开索引里。',
  draft: true,
});

describe('buildSearchIndex', () => {
  it('maps published posts to /archives/<slug> and works to /works/<slug>', () => {
    const index = buildSearchIndex([waffo], [weaver]);

    expect(index).toHaveLength(2);
    expect(index).toContainEqual({
      type: 'post',
      title: 'Waffo 支付复盘',
      url: '/archives/waffo-payment-retro',
      summary: '支付渠道接入、风控与退款的取舍。',
      tags: ['Weaver', '支付'],
      date: '2026-12-08',
    } satisfies SearchEntry);
    expect(index).toContainEqual({
      type: 'work',
      title: 'Weaver',
      url: '/works/weaver',
      summary: 'Chrome 新标签页工作空间',
      tags: ['TypeScript', 'Chrome Extension', 'Supabase'],
      date: '2026-11-18',
    } satisfies SearchEntry);
  });

  it('excludes posts marked draft: true', () => {
    const index = buildSearchIndex([waffo, secretDraft, migrationNotes], []);

    expect(index.map((entry) => entry.url)).toEqual([
      '/archives/waffo-payment-retro',
      '/archives/halo-migration',
    ]);
    expect(JSON.stringify(index)).not.toContain('secret-draft');
    expect(JSON.stringify(index)).not.toContain('还没写完的草稿');
  });

  it('lists works by featuredOrder first, then posts newest first', () => {
    const index = buildSearchIndex([migrationNotes, waffo], [ollama, weaver]);

    expect(index.map((entry) => entry.url)).toEqual([
      '/works/weaver',
      '/works/awesome-ollama-server',
      '/archives/waffo-payment-retro',
      '/archives/halo-migration',
    ]);
  });

  it('formats dates as YYYY-MM-DD in the site time zone (Asia/Shanghai)', () => {
    const lateNightUtc = post({
      title: '凌晨发布',
      slug: 'late-night',
      publishedAt: '2026-08-26T18:30:00Z',
    });

    const [entry] = buildSearchIndex([lateNightUtc], []);

    expect(entry?.date).toBe('2026-08-27');
  });

  it('truncates long CJK summaries cleanly with a single ellipsis', () => {
    const longSummary = '把散落的标签页织成有序的空间。'.repeat(20);
    const [entry] = buildSearchIndex(
      [post({ title: '长摘要', slug: 'long-cjk', publishedAt: '2026-12-01', summary: longSummary })],
      []
    );
    const summary = entry?.summary ?? '';

    expect(Array.from(summary).length).toBeLessThanOrEqual(SEARCH_SUMMARY_MAX_LENGTH + 1);
    expect(summary.endsWith('…')).toBe(true);
    expect(summary).not.toMatch(/[。，、\s]…$/);
    expect(longSummary.startsWith(summary.slice(0, -1))).toBe(true);
  });

  it('truncates long English summaries on a word boundary', () => {
    const longSummary =
      'Weaving scattered browser tabs into one tidy space requires patience, careful data modelling, ' +
      'conflict-free merging across devices, and a surprisingly large amount of empathy for people ' +
      'who keep three hundred tabs open at all times.';
    const [entry] = buildSearchIndex(
      [post({ title: 'Long', slug: 'long-en', publishedAt: '2026-12-01', summary: longSummary })],
      []
    );
    const summary = entry?.summary ?? '';
    const kept = summary.slice(0, -1);

    expect(summary.endsWith('…')).toBe(true);
    expect(Array.from(summary).length).toBeLessThanOrEqual(SEARCH_SUMMARY_MAX_LENGTH + 1);
    expect(longSummary.startsWith(kept)).toBe(true);
    expect(kept).toMatch(/[A-Za-z]$/);
    expect(longSummary.charAt(kept.length)).toMatch(/[\s,.;:]/);
  });

  it('keeps short summaries intact but collapses stray whitespace', () => {
    const [entry] = buildSearchIndex(
      [
        post({
          title: 'Short',
          slug: 'short',
          publishedAt: '2026-12-01',
          summary: '  第一行\n\n  第二行  ',
        }),
      ],
      []
    );

    expect(entry?.summary).toBe('第一行 第二行');
  });

  it('derives a plain-text summary from the body when a post has no summary', () => {
    const body = [
      '## 背景',
      '',
      '这是**正文**，含有[一个链接](https://example.com/very/long/url)和 `pnpm build`。',
      '',
      '```ts',
      'const secretToken = "should-not-leak";',
      '```',
      '',
      '![架构图](/upload/arch.png)',
    ].join('\n');
    const [entry] = buildSearchIndex(
      [post({ title: '无摘要', slug: 'no-summary', publishedAt: '2026-12-01' }, body)],
      []
    );
    const summary = entry?.summary ?? '';

    expect(summary).toContain('这是正文，含有一个链接和 pnpm build。');
    expect(summary.startsWith('背景')).toBe(true);
    for (const leaked of ['**', '](', '```', 'secretToken', '![', 'https://', '/upload/', '##']) {
      expect(summary).not.toContain(leaked);
    }
  });

  it('returns an empty summary instead of failing when a post has no summary or body', () => {
    const [entry] = buildSearchIndex(
      [post({ title: '空文章', slug: 'empty', publishedAt: '2026-12-01' })],
      []
    );

    expect(entry?.summary).toBe('');
  });
});

describe('filterSearchEntries', () => {
  const entries: SearchEntry[] = [
    {
      type: 'post',
      title: '随笔：键盘与咖啡',
      url: '/archives/keyboard',
      summary: '最近在用 Chrome 写作，顺手聊聊工具。',
      tags: [],
      date: '2026-09-01',
    },
    {
      type: 'post',
      title: '标签页管理的思考',
      url: '/archives/tabs',
      summary: '为什么需要新的标签页工具',
      tags: ['chrome', '产品'],
      date: '2026-10-01',
    },
    {
      type: 'work',
      title: 'Weaver',
      url: '/works/weaver',
      summary: 'Chrome 新标签页工作空间',
      tags: ['TypeScript', 'Chrome Extension'],
      date: '2026-11-18',
    },
    {
      type: 'post',
      title: 'Chrome 扩展上架复盘',
      url: '/archives/chrome-store',
      summary: '从提审到上架的完整记录',
      tags: ['Weaver'],
      date: '2026-11-20',
    },
    {
      type: 'post',
      title: 'Waffo 支付复盘',
      url: '/archives/waffo',
      summary: '支付渠道接入、风控与退款的取舍。',
      tags: ['支付', 'Weaver'],
      date: '2026-12-08',
    },
    {
      type: 'post',
      title: 'Halo Migration Notes',
      url: '/archives/halo-migration',
      summary: 'How 300 Halo posts moved to Astro without breaking a single URL.',
      tags: ['Astro', 'Migration'],
      date: '2026-10-05',
    },
  ];

  const urlsFor = (query: string) => filterSearchEntries(entries, query).map((entry) => entry.url);

  it('matches English substrings case-insensitively across title, summary and tags', () => {
    expect(urlsFor('MIGRATION')).toContain('/archives/halo-migration'); // title
    expect(urlsFor('broken')).toEqual([]);
    expect(urlsFor('breaking')).toEqual(['/archives/halo-migration']); // summary only
    expect(urlsFor('typescript')).toEqual(['/works/weaver']); // tag only
    expect(urlsFor('ASTRO')).toEqual(['/archives/halo-migration']); // summary + tag
  });

  it('matches CJK substrings across title, summary and tags', () => {
    expect(urlsFor('复盘').sort()).toEqual(['/archives/chrome-store', '/archives/waffo']); // title
    expect(urlsFor('风控')).toEqual(['/archives/waffo']); // summary only
    expect(urlsFor('产品')).toEqual(['/archives/tabs']); // tag only
  });

  it('ranks title matches above summary- and tag-only matches', () => {
    const urls = urlsFor('chrome');

    expect(urls).toHaveLength(4);
    expect(urls[0]).toBe('/archives/chrome-store'); // the only title match, listed late in the index
    expect(urls.at(-1)).toBe('/archives/keyboard'); // summary-only match ranks last
  });

  it('requires every whitespace-separated term to match somewhere', () => {
    expect(urlsFor('支付 weaver')).toEqual(['/archives/waffo']);
    expect(urlsFor('支付 kubernetes')).toEqual([]);
  });

  it('splits mixed CJK and Latin queries typed without spaces', () => {
    expect(urlsFor('chrome复盘')).toEqual(['/archives/chrome-store']);
  });

  it('normalizes full-width characters in the query', () => {
    expect(urlsFor('ＷＥＡＶＥＲ')[0]).toBe('/works/weaver');
  });

  it('ignores punctuation-only terms in the query', () => {
    expect(urlsFor('支付，')).toEqual(['/archives/waffo']);
  });

  it('returns an empty array for a blank query', () => {
    expect(filterSearchEntries(entries, '')).toEqual([]);
    expect(filterSearchEntries(entries, '   ')).toEqual([]);
    expect(filterSearchEntries(entries, '\n\t')).toEqual([]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterSearchEntries(entries, 'kubernetes')).toEqual([]);
  });

  it('caps the result list at a default limit, overridable per call', () => {
    const many: SearchEntry[] = Array.from({ length: DEFAULT_SEARCH_LIMIT + 10 }, (_, i) => ({
      type: 'post',
      title: `Astro note ${i + 1}`,
      url: `/archives/astro-note-${i + 1}`,
      summary: '',
      tags: [],
    }));

    const capped = filterSearchEntries(many, 'astro');
    expect(capped).toHaveLength(DEFAULT_SEARCH_LIMIT);
    expect(capped[0]?.url).toBe('/archives/astro-note-1'); // ties keep index order
    expect(filterSearchEntries(many, 'astro', { limit: 5 })).toHaveLength(5);
  });

  it('does not mutate the entries it is given', () => {
    const snapshot = structuredClone(entries);
    filterSearchEntries(entries, 'chrome');
    expect(entries).toEqual(snapshot);
  });
});

describe('highlightSegments', () => {
  it('splits text into matched and unmatched segments case-insensitively', () => {
    expect(highlightSegments('Waffo 支付复盘', 'waffo 复盘')).toEqual([
      { text: 'Waffo', match: true },
      { text: ' 支付', match: false },
      { text: '复盘', match: true },
    ]);
  });

  it('merges overlapping matches into a single segment', () => {
    expect(highlightSegments('abcabc', 'abc bca')).toEqual([{ text: 'abcabc', match: true }]);
  });

  it('returns the whole text unmatched for a blank or non-matching query', () => {
    expect(highlightSegments('Weaver', '   ')).toEqual([{ text: 'Weaver', match: false }]);
    expect(highlightSegments('Weaver', 'zzz')).toEqual([{ text: 'Weaver', match: false }]);
  });
});

describe('buildSearchIndex full-body content', () => {
  it('stores the cleaned plain-text body of posts and works as content, without fenced code', () => {
    const postBody = [
      '## 背景',
      '',
      '这里讲**对象级合并**，见[文档](https://example.com/docs)。',
      '',
      '```ts',
      'const leakedFromCode = true;',
      '```',
      '',
      '最后一段。',
    ].join('\n');
    const index = buildSearchIndex(
      [post({ title: '同步', slug: 'sync', publishedAt: '2026-12-01', summary: '摘要' }, postBody)],
      [
        work(
          {
            title: 'Weaver',
            slug: 'weaver',
            tagline: '新标签页',
            group: 'product-fde',
            statusBadge: '已上架',
            featured: true,
            featuredOrder: 1,
            links: [],
            techStack: [],
            publishedAt: '2026-12-07',
          },
          '我做 Weaver，是想让新标签页成为**整理浏览现场**的地方。\n\nPro 提供历史版本恢复。'
        ),
      ]
    );

    expect(index.find((entry) => entry.url === '/archives/sync')?.content).toBe(
      '背景 这里讲对象级合并，见文档。 最后一段。'
    );
    expect(index.find((entry) => entry.url === '/works/weaver')?.content).toBe(
      '我做 Weaver，是想让新标签页成为整理浏览现场的地方。 Pro 提供历史版本恢复。'
    );
    expect(JSON.stringify(index)).not.toContain('leakedFromCode');
  });

  it('omits content when the body is empty', () => {
    const [entry] = buildSearchIndex(
      [post({ title: '空文章', slug: 'empty', publishedAt: '2026-12-01' })],
      []
    );

    expect(entry).not.toHaveProperty('content');
  });
});

describe('filterSearchEntries full-body matching', () => {
  const docs: SearchEntry[] = [
    {
      type: 'post',
      title: '随笔',
      url: '/archives/essay',
      summary: '一些想法。',
      tags: [],
      content: '这篇顺带聊到了 Supabase 迁移和对象级合并。',
    },
    {
      type: 'post',
      title: '同步的取舍',
      url: '/archives/sync',
      summary: '为什么选择对象级合并。',
      tags: [],
      content: '正文略。',
    },
    {
      type: 'work',
      title: 'Weaver',
      url: '/works/weaver',
      summary: '新标签页',
      tags: ['Supabase'],
      content: '基础功能不要求登录。',
    },
    {
      type: 'post',
      title: '对象级合并实践',
      url: '/archives/merge',
      summary: '实践记录',
      tags: [],
    },
  ];
  const urlsFor = (query: string) => filterSearchEntries(docs, query).map((entry) => entry.url);

  it('finds terms that only appear in the body', () => {
    expect(urlsFor('迁移')).toEqual(['/archives/essay']);
    expect(urlsFor('不要求登录')).toEqual(['/works/weaver']);
  });

  it('ranks title matches first, then summary or tag matches, then body-only matches', () => {
    expect(urlsFor('对象级合并')).toEqual(['/archives/merge', '/archives/sync', '/archives/essay']);
    expect(urlsFor('supabase')).toEqual(['/works/weaver', '/archives/essay']);
  });

  it('requires every term to match somewhere, including the body', () => {
    expect(urlsFor('supabase 迁移')).toEqual(['/archives/essay']);
    expect(urlsFor('supabase 登录')).toEqual(['/works/weaver']);
  });
});

describe('getMatchContext', () => {
  const entry = (overrides: Partial<SearchEntry>): SearchEntry => ({
    type: 'post',
    title: '标题',
    url: '/archives/t',
    summary: '摘要',
    tags: [],
    ...overrides,
  });
  const content = `${'开头'.repeat(30)}关键的对象级合并在这里${'结尾'.repeat(30)}`;

  it('returns a window of body text around the first match, with ellipses where it was cut', () => {
    expect(getMatchContext(entry({ content }), '对象级合并', { radius: 6 })).toBe(
      '…头开头关键的对象级合并在这里结尾结…'
    );
  });

  it('skips the ellipsis on a side that reaches the start or end of the body', () => {
    expect(getMatchContext(entry({ content: '对象级合并在开头' }), '对象级合并', { radius: 6 })).toBe(
      '对象级合并在开头'
    );
  });

  it('returns nothing when the match is already visible in the title or summary', () => {
    expect(getMatchContext(entry({ title: '对象级合并', content }), '对象级合并')).toBeUndefined();
    expect(getMatchContext(entry({ summary: '关于对象级合并', content }), '对象级合并')).toBeUndefined();
  });

  it('returns nothing when the body does not contain any term', () => {
    expect(getMatchContext(entry({ tags: ['产品'], content: '无关的正文' }), '产品')).toBeUndefined();
    expect(getMatchContext(entry({}), '产品')).toBeUndefined();
  });

  it('snaps Latin text to whole words', () => {
    const latin = 'The quick brown fox jumps over the lazy dog near the riverbank today';
    expect(getMatchContext(entry({ content: latin }), 'lazy', { radius: 12 })).toBe('…over the lazy dog near…');
  });

  it('keeps CJK context when a cut lands inside a Latin word with no space after it', () => {
    const mixed = 'co就是一个generator的发动机，或者自动执行器。好了';
    expect(getMatchContext(entry({ content: mixed }), '自动执行器', { radius: 12 })).toBe(
      '…的发动机，或者自动执行器。好了'
    );
    expect(getMatchContext(entry({ content: '自动执行器很像promise的写法' }), '自动执行器', { radius: 8 })).toBe(
      '自动执行器很像…'
    );
  });

  it('never splits emoji or other grapheme clusters', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(
      getMatchContext(entry({ content: `${family.repeat(10)}关键词${family.repeat(10)}` }), '关键词', {
        radius: 2,
      })
    ).toBe(`…${family}关键词${family}…`);
  });
});

describe('highlightSegments with normalization', () => {
  it('maps matches in full-width text back to the original characters', () => {
    expect(highlightSegments('Ｗｅａｖｅｒ 发布', 'weaver')).toEqual([
      { text: 'Ｗｅａｖｅｒ', match: true },
      { text: ' 发布', match: false },
    ]);
  });

  it('highlights whole compatibility characters that expand under NFKC', () => {
    expect(highlightSegments('ﬁle system', 'file')).toEqual([
      { text: 'ﬁle', match: true },
      { text: ' system', match: false },
    ]);
    expect(highlightSegments('Ⅻ章', 'xii')).toEqual([
      { text: 'Ⅻ', match: true },
      { text: '章', match: false },
    ]);
  });

  it('keeps indices aligned when lower-casing changes string length', () => {
    expect(highlightSegments('İstanbul guide', 'stanbul')).toEqual([
      { text: 'İ', match: false },
      { text: 'stanbul', match: true },
      { text: ' guide', match: false },
    ]);
  });
});

describe('loadSearchIndex', () => {
  const url = '/search-index.json';
  const valid: SearchEntry = {
    type: 'post',
    title: 'A',
    url: '/archives/a',
    summary: '',
    tags: ['x'],
    date: '2026-12-08',
    content: '正文',
  };
  const respond = (body: string, status = 200) => async () =>
    new Response(body, { status, headers: { 'Content-Type': 'application/json' } });

  it('returns the entries of a valid index', async () => {
    await expect(loadSearchIndex(url, respond(JSON.stringify([valid])))).resolves.toEqual([valid]);
  });

  it('drops malformed entries instead of failing the whole index', async () => {
    const body = JSON.stringify([valid, { title: 'no url' }, null, { ...valid, type: 'page' }, { ...valid, tags: 'x' }]);
    await expect(loadSearchIndex(url, respond(body))).resolves.toEqual([valid]);
  });

  it('rejects with the HTTP status when the request fails', async () => {
    await expect(loadSearchIndex(url, respond('<!doctype html>', 404))).rejects.toMatchObject({
      name: 'SearchIndexError',
      reason: 'http',
      status: 404,
    });
  });

  it('rejects network failures', async () => {
    const offline = async (): Promise<Response> => {
      throw new TypeError('Failed to fetch');
    };
    await expect(loadSearchIndex(url, offline)).rejects.toMatchObject({ reason: 'network' });
  });

  it('rejects a body that is not a JSON array', async () => {
    await expect(loadSearchIndex(url, respond('{"entries":[]}'))).rejects.toMatchObject({ reason: 'format' });
    await expect(loadSearchIndex(url, respond('not json'))).rejects.toMatchObject({ reason: 'format' });
  });
});

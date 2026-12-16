import { describe, it, expect } from 'vitest';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';
import {
  buildSearchIndex,
  filterSearchEntries,
  getMatchContext,
  SEARCH_SUMMARY_MAX_LENGTH,
} from '../src/lib/search';
import { markdownToPlainText } from '../src/lib/text';
import { publishedPosts, sourcePosts, sourceWorks } from './fixtures/source-content';

const index = buildSearchIndex(sourcePosts, sourceWorks);

describe('search index built from the real content', () => {
  it('indexes every published post and work exactly once', () => {
    const expected = [
      ...publishedPosts.map(({ data, body }) => ({
        type: 'post', url: `/archives/${data.slug}`, title: data.title, content: markdownToPlainText(body),
      })),
      ...sourceWorks.map(({ data, body }) => ({
        type: 'work', url: `/works/${data.slug}`, title: data.title, content: markdownToPlainText(body),
      })),
    ];
    const actual = index.map(({ type, url, title, content }) => ({ type, url, title, content: content ?? '' }));
    expect(new Set(actual.map(({ url }) => url)).size).toBe(actual.length);
    expect(actual.sort((a, b) => a.url.localeCompare(b.url)))
      .toEqual(expected.sort((a, b) => a.url.localeCompare(b.url)));
  });

  it('produces clean titles, summaries and body text', () => {
    const leftovers = [/\]\(/, /!\[/, /```/, /~~~/, /\*\*/, /<!--/, /&(?:lt|gt|amp|quot|nbsp|#\d+);/, /\n/];
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

    for (const entry of index) {
      expect(entry.title.trim(), entry.url).not.toBe('');
      expect([...segmenter.segment(entry.summary)].length, entry.url).toBeLessThanOrEqual(SEARCH_SUMMARY_MAX_LENGTH + 1);
      for (const text of [entry.summary, entry.content ?? '']) {
        for (const pattern of leftovers) expect(text, `${entry.url} ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});

describe('fixed legacy search samples', () => {
  const post = (slug: string, title: string, body: string, summary = '迁移存档') => ({
    data: postFrontmatterSchema.parse({ slug, title, summary, publishedAt: '2024-01-01' }),
    body,
  });
  const samples = buildSearchIndex([
    post('generator异步原理', '异步原理', '这是自动执行器。\n\n```js\njasonplacerholder()\n```'),
    post('Linux-Swap-Sapce', 'Linux 内存管理', '配置交换空间。'),
    post('process_git_with_node.js', '自动化运行', '后台进程配置。', 'Linux 工具'),
    post('patch-package-use', '依赖补丁', '这里介绍 patches 的用法，以及 Linux 环境下的差异。'),
  ], [{
    data: workFrontmatterSchema.parse({
      slug: 'weaver', title: 'Weaver', tagline: 'Chrome 扩展', group: 'product-fde',
      statusBadge: '独立产品', featured: true, featuredOrder: 1,
      links: [], techStack: [], publishedAt: '2024-01-01',
    }),
    body: '支持历史版本恢复。',
  }]);

  it('preserves Chinese, mixed-case and dotted legacy URL segments', () => {
    expect(samples.map(({ url }) => url)).toEqual(expect.arrayContaining([
      '/archives/generator异步原理',
      '/archives/Linux-Swap-Sapce',
      '/archives/process_git_with_node.js',
    ]));
  });

  it('leaves fenced code out of search and snippets', () => {
    expect(filterSearchEntries(samples, 'jasonplacerholder')).toEqual([]);
    expect(samples.find(({ url }) => url === '/archives/generator异步原理')?.content)
      .toBe('这是自动执行器。');
  });

  it.each([
    ['自动执行器', '/archives/generator异步原理'],
    ['patches', '/archives/patch-package-use'],
    ['历史版本恢复', '/works/weaver'],
  ])('finds the body-only term %s in %s', (term, url) => {
    const entry = samples.find((candidate) => candidate.url === url)!;
    expect([entry.title, entry.summary, ...entry.tags].join('\n')).not.toContain(term);
    expect(filterSearchEntries(samples, term).map((hit) => hit.url)).toContain(url);
    expect(getMatchContext(entry, term)).toContain(term);
  });

  it('ranks title, summary and body matches in that order', () => {
    expect(filterSearchEntries(samples, 'linux').map((entry) => entry.url)).toEqual([
      '/archives/Linux-Swap-Sapce',
      '/archives/process_git_with_node.js',
      '/archives/patch-package-use',
    ]);
  });
});

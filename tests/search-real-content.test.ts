/**
 * Integration: builds the ⌘K index from the real migrated posts and works on disk
 * (the same `{ data, body }` shape `getCollection()` returns) and checks coverage,
 * cleanliness, full-body matching, ranking tiers and the serialized size.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, it, expect } from 'vitest';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';
import {
  buildSearchIndex,
  filterSearchEntries,
  getMatchContext,
  SEARCH_SUMMARY_MAX_LENGTH,
  type SearchEntry,
} from '../src/lib/search';

const contentDir = fileURLToPath(new URL('../src/content/', import.meta.url));

function readCollection<T>(dir: string, schema: { parse(value: unknown): T }) {
  return readdirSync(`${contentDir}${dir}`)
    .filter((file) => /\.mdx?$/.test(file))
    .sort()
    .map((file) => {
      const raw = readFileSync(`${contentDir}${dir}/${file}`, 'utf8');
      const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
      if (!match) throw new Error(`${dir}/${file} has no frontmatter`);
      return { file, data: schema.parse(parse(match[1] ?? '')), body: match[2] ?? '' };
    });
}

const posts = readCollection('posts', postFrontmatterSchema);
const works = readCollection('works', workFrontmatterSchema);
const published = posts.filter(({ data }) => !data.draft);
const index = buildSearchIndex(posts, works);

const byUrl = (url: string) => {
  const entry = index.find((candidate) => candidate.url === url);
  if (!entry) throw new Error(`missing ${url}`);
  return entry;
};
const fold = (value: string) => value.normalize('NFKC').toLowerCase();
const graphemes = (value: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)];

/** Legacy Halo URLs with Chinese slugs; they must stay reachable from search verbatim. */
const CHINESE_SLUGS = [
  'generator异步原理',
  'juypternotebook前端二次开发',
  '一篇帮你彻底弄懂nodejs中的buffer',
  '小米路由器r3g刷机指南',
  '树莓派创建热点与node脚本自动启动',
  '浅尝辄止react是如何工作的',
];

describe('search index built from the real content', () => {
  it('indexes every published post at /archives/<slug> and every work at /works/<slug>', () => {
    expect(published.length).toBeGreaterThanOrEqual(31);
    expect(works.length).toBeGreaterThanOrEqual(5);

    const postUrls = index.filter((entry) => entry.type === 'post').map((entry) => entry.url);
    const workUrls = index.filter((entry) => entry.type === 'work').map((entry) => entry.url);
    expect(postUrls.sort()).toEqual(published.map(({ data }) => `/archives/${data.slug}`).sort());
    expect(workUrls.sort()).toEqual(works.map(({ data }) => `/works/${data.slug}`).sort());
    expect(new Set(index.map((entry) => entry.url)).size).toBe(index.length);
  });

  it('keeps the six legacy Chinese slugs verbatim', () => {
    for (const slug of CHINESE_SLUGS) {
      expect(byUrl(`/archives/${slug}`).type).toBe('post');
    }
  });

  it('produces clean titles, summaries and body text', () => {
    const leftovers = [/\]\(/, /!\[/, /```/, /~~~/, /\*\*/, /<!--/, /&(?:lt|gt|amp|quot|nbsp|#\d+);/, /\n/];

    for (const entry of index) {
      expect(entry.title.trim(), entry.url).not.toBe('');
      expect(graphemes(entry.summary).length, entry.url).toBeLessThanOrEqual(SEARCH_SUMMARY_MAX_LENGTH + 1);
      for (const text of [entry.summary, entry.content ?? '']) {
        for (const pattern of leftovers) expect(text, `${entry.url} ${pattern}`).not.toMatch(pattern);
      }
    }

    const withBody = [...published, ...works].filter(({ body }) => body.trim() !== '');
    expect(index.filter((entry) => entry.content).length).toBe(withBody.length);
  });

  it('leaves fenced code out of the body text', () => {
    const generator = byUrl('/archives/generator异步原理');
    expect(generator.content).toContain('自动执行器');
    expect(generator.content).not.toContain('jasonplacerholder');
  });

  it.each([
    ['自动执行器', '/archives/generator异步原理'],
    ['patches', '/archives/patch-package-use'],
    ['历史版本恢复', '/works/weaver'],
  ])('finds the body-only term %s in %s', (term, url) => {
    const entry = byUrl(url);
    const visible = [entry.title, entry.summary, ...entry.tags].map(fold).join('\n');
    expect(visible).not.toContain(fold(term));

    expect(filterSearchEntries(index, term).map((hit) => hit.url)).toContain(url);
    expect(getMatchContext(entry, term)).toContain(term);
  });

  it.each([
    ['javascript', [0, 1, 2]],
    ['linux', [0, 1, 2]],
    ['前端', [0, 1]],
  ] as const)(
    'ranks %s hits by the available title, summary/tag and body tiers',
    (term, expectedTiers) => {
      const tierOf = (entry: SearchEntry) => {
        if (fold(entry.title).includes(term)) return 0;
        if ([entry.summary, ...entry.tags].some((field) => fold(field).includes(term))) return 1;
        return 2;
      };
      const tiers = filterSearchEntries(index, term, { limit: index.length }).map(tierOf);

      expect(new Set(tiers)).toEqual(new Set(expectedTiers));
      expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    }
  );

  it('keeps the serialized index lean', () => {
    const bytes = Buffer.byteLength(JSON.stringify(index), 'utf8');
    // ~150 KB today for 31 posts + 5 works. Past this, move to a split or Pagefind-style index.
    expect(bytes).toBeLessThan(300 * 1024);
  });
});

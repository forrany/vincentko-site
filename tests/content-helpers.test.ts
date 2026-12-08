import { describe, expect, it } from 'vitest';
import {
  WORK_KINDS,
  categoryPath,
  findWork,
  getAdjacentPosts,
  getCategoryIndex,
  getPostSerials,
  getTagIndex,
  getWorkKind,
  getWorkKindLabel,
  groupPostsByYear,
  sortWorks,
  tagPath,
  termSlug,
} from '../src/lib/content';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';

function post(slug: string, publishedAt: string, data: Record<string, unknown> = {}) {
  return { id: slug, data: postFrontmatterSchema.parse({ title: slug, slug, publishedAt, ...data }) };
}

function work(slug: string, data: Record<string, unknown> = {}) {
  return {
    id: slug,
    data: workFrontmatterSchema.parse({
      title: slug, slug, tagline: slug, group: 'product-fde', statusBadge: '发布',
      featured: true, featuredOrder: 1, links: [], techStack: [], publishedAt: '2026-01-01', ...data,
    }),
  };
}

describe('work kinds', () => {
  it('splits product-fde works into independent products and FDE deliveries', () => {
    expect(getWorkKind(work('weaver', { kind: 'product' }).data)).toBe('product');
    expect(getWorkKind(work('weaver').data)).toBe('product');
    expect(getWorkKind(work('bilin-aside', { kind: 'fde' }).data)).toBe('fde');
  });

  it('always files open-source works as open source', () => {
    expect(getWorkKind(work('ollama', { group: 'open-source' }).data)).toBe('open-source');
    expect(getWorkKind(work('ollama', { group: 'open-source', kind: 'fde' }).data)).toBe('open-source');
  });

  it('labels the filters in display order', () => {
    expect(WORK_KINDS.map(({ label }) => label)).toEqual(['独立产品', '开源项目', '商业交付']);
    expect(getWorkKindLabel('fde')).toBe('商业交付');
  });

  it('rejects an unknown kind', () => {
    expect(() => work('x', { kind: 'side-project' })).toThrow();
  });

  it('sorts featured works by featuredOrder before the rest, and finds by exact slug', () => {
    const weaver = work('weaver', { featuredOrder: 1 });
    const aside = work('bilin-aside', { featuredOrder: 2 });
    const script = work('script', { featured: false, featuredOrder: 0, group: 'open-source' });
    const sorted = sortWorks([script, aside, weaver]);
    expect(sorted.map(({ data }) => data.slug)).toEqual(['weaver', 'bilin-aside', 'script']);
    expect(findWork(sorted, 'bilin-aside')).toBe(aside);
    expect(findWork(sorted, 'Weaver')).toBeUndefined();
    expect(findWork(sorted, undefined)).toBeUndefined();
  });
});

describe('post chronology', () => {
  const oldest = post('oldest', '2018-08-15T04:00:00Z');
  const middle = post('middle', '2024-03-15T10:14:00Z');
  // 2024-12-31 20:00 UTC is already 2025-01-01 in Shanghai.
  const newYear = post('new-year', '2024-12-31T20:00:00Z');
  const newest = post('newest', '2025-09-25T09:31:19Z');
  const draft = post('draft', '2026-12-08', { draft: true });
  const posts = [middle, draft, newest, oldest, newYear];

  it('groups published posts by Asia/Shanghai year, newest first', () => {
    expect(groupPostsByYear(posts)).toEqual([
      { year: 2025, posts: [newest, newYear] },
      { year: 2024, posts: [middle] },
      { year: 2018, posts: [oldest] },
    ]);
  });

  it('links each post to its older and newer neighbour, skipping drafts', () => {
    expect(getAdjacentPosts(posts, 'middle')).toEqual({ previous: oldest, next: newYear });
    expect(getAdjacentPosts(posts, 'newest')).toEqual({ previous: newYear });
    expect(getAdjacentPosts(posts, 'oldest')).toEqual({ next: middle });
    expect(getAdjacentPosts(posts, 'draft')).toEqual({});
    expect(getAdjacentPosts(posts, 'missing')).toEqual({});
  });

  it('numbers published posts from the oldest', () => {
    expect([...getPostSerials(posts)]).toEqual([
      ['newest', 4],
      ['new-year', 3],
      ['middle', 2],
      ['oldest', 1],
    ]);
  });
});

describe('term slugs', () => {
  it.each([
    ['前端开发', '前端开发'],
    ['JavaScript', 'JavaScript'],
    ['Node.js', 'Node.js'],
    ['d3.js', 'd3.js'],
    ['vibe coding', 'vibe-coding'],
    ['Node 脚本自启动', 'Node-脚本自启动'],
    ['  jupyter   notebook ', 'jupyter-notebook'],
    ['CI/CD', 'CI-CD'],
    ['C#', 'C-sharp'],
    ['50%', '50-percent'],
    ['a?b', 'a-b'],
    ['..', '--'],
    ['/', '-'],
  ])('maps %j to %j', (label, slug) => {
    expect(termSlug(label)).toBe(slug);
  });

  it('builds encoded paths that decode back to the slug', () => {
    expect(tagPath('vibe coding')).toBe('/tags/vibe-coding');
    expect(tagPath('前端')).toBe('/tags/%E5%89%8D%E7%AB%AF');
    expect(decodeURIComponent(tagPath('Node 脚本自启动'))).toBe('/tags/Node-脚本自启动');
    expect(categoryPath('科技玩家')).toBe(`/categories/${encodeURIComponent('科技玩家')}`);
  });
});

describe('tag and category indexes', () => {
  const a = post('a', '2024-01-01', { tags: ['vibe coding', 'AI'], category: '前端' });
  const b = post('b', '2025-01-01', { tags: ['vibe-coding', 'AI', 'AI'], category: '前端' });
  const c = post('c', '2023-01-01', { tags: ['vibe coding'], category: '笔记' });
  const hidden = post('hidden', '2026-01-01', { tags: ['secret'], category: '草稿', draft: true });

  it('merges spellings that share a slug and keeps the most used one as the label', () => {
    const tags = getTagIndex([a, b, c, hidden]);
    expect(tags.map(({ name, slug, count }) => ({ name, slug, count }))).toEqual([
      { name: 'vibe coding', slug: 'vibe-coding', count: 3 },
      { name: 'AI', slug: 'AI', count: 2 },
    ]);
    expect(tags[0]?.posts).toEqual([b, a, c]);
  });

  it('indexes categories without drafts, most used first', () => {
    expect(getCategoryIndex([a, b, c, hidden]).map(({ name, count, posts }) => [name, count, posts])).toEqual([
      ['前端', 2, [b, a]],
      ['笔记', 1, [c]],
    ]);
  });
});

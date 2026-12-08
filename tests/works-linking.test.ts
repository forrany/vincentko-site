import { describe, expect, it } from 'vitest';
import {
  getAllCategories,
  getAllTags,
  getFeaturedWorks,
  getRecentPosts,
  getRelatedPostsForWork,
  groupPostsByYearSeason,
  groupWorks,
} from '../src/lib/content';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';

function work(slug: string, featuredOrder: number, group: 'product-fde' | 'open-source', featured = true) {
  return { id: slug, data: workFrontmatterSchema.parse({
    title: slug, slug, tagline: slug, group, statusBadge: '发布',
    featured, featuredOrder, links: [], techStack: [], publishedAt: '2026-01-01',
  }) };
}

function post(slug: string, publishedAt: string, data: Record<string, unknown> = {}) {
  return { id: slug, data: postFrontmatterSchema.parse({ title: slug, slug, publishedAt, ...data }) };
}

const weaver = work('weaver', 1, 'product-fde');
const aside = work('bilin-aside', 2, 'product-fde');
const ollama = work('awesome-ollama-server', 3, 'open-source');
const script = work('taobao-auto-clicker', 4, 'open-source', false);
const works = [script, ollama, aside, weaver];

const feb = post('feb', '2026-02-28', { relatedWork: 'weaver', tags: ['AI', 'AI', 'Chrome'], category: '工程' });
const mar = post('mar', '2026-03-01', { relatedWork: 'aside', tags: ['AI'], category: '随笔' });
const jun = post('jun', '2026-06-01', { relatedWork: 'weaver', tags: ['Chrome'], category: '工程' });
const sep = post('sep', '2026-09-01');
const dec = post('dec', '2026-12-01');
const older = post('older', '2025-11-30');
const draft = post('draft', '2026-12-08', { relatedWork: 'weaver', draft: true, tags: ['draft'], category: 'draft' });
const posts = [feb, dec, mar, older, draft, jun, sep];

describe('work collections', () => {
  it('sorts only featured works with Weaver first', () => {
    expect(getFeaturedWorks(works)).toEqual([weaver, aside, ollama]);
  });

  it('groups all works in featured order, even if not featured', () => {
    expect(groupWorks(works)).toEqual({ productFde: [weaver, aside], openSource: [ollama, script] });
  });

  it('links only published posts for the exact work slug, newest first', () => {
    expect(getRelatedPostsForWork(posts, 'weaver')).toEqual([jun, feb]);
    expect(getRelatedPostsForWork(posts, 'Weaver')).toEqual([]);
  });
});

describe('published post collections', () => {
  it('sorts published posts newest first and optionally limits them', () => {
    expect(getRecentPosts(posts, 2)).toEqual([dec, sep]);
    expect(getRecentPosts(posts, 0)).toEqual([]);
    expect(getRecentPosts(posts)).toEqual([dec, sep, jun, mar, feb, older]);
  });

  it('groups by descending year and season in newest-first seasonal order', () => {
    expect(groupPostsByYearSeason(posts)).toEqual([
      { year: 2026, seasons: [
        { season: '冬', posts: [dec, feb] },
        { season: '秋', posts: [sep] },
        { season: '夏', posts: [jun] },
        { season: '春', posts: [mar] },
      ] },
      { year: 2025, seasons: [{ season: '秋', posts: [older] }] },
    ]);
  });

  it('counts each published post once per tag and ignores missing categories', () => {
    expect(getAllTags(posts)).toEqual([{ tag: 'AI', count: 2 }, { tag: 'Chrome', count: 2 }]);
    expect(getAllCategories(posts)).toEqual([{ category: '工程', count: 2 }, { category: '随笔', count: 1 }]);
  });
});

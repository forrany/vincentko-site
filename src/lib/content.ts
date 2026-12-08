import type { RSSFeedItem } from '@astrojs/rss';
import type { PostFrontmatter, WorkFrontmatter } from './schemas';

type WorkData = { data: WorkFrontmatter };
type PostData = { data: PostFrontmatter };

function byFeaturedOrder(a: WorkData, b: WorkData): number {
  return a.data.featuredOrder - b.data.featuredOrder;
}

export function getFeaturedWorks<T extends WorkData>(works: readonly T[]): T[] {
  return works.filter(({ data }) => data.featured).sort(byFeaturedOrder);
}

export function groupWorks<T extends WorkData>(works: readonly T[]): { productFde: T[]; openSource: T[] } {
  return {
    productFde: works.filter(({ data }) => data.group === 'product-fde').sort(byFeaturedOrder),
    openSource: works.filter(({ data }) => data.group === 'open-source').sort(byFeaturedOrder),
  };
}

export function getRecentPosts<T extends PostData>(posts: readonly T[], limit?: number): T[] {
  const published = posts
    .filter(({ data }) => !data.draft)
    .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime());
  return limit === undefined ? published : published.slice(0, Math.max(0, limit));
}

export function getRelatedPostsForWork<T extends PostData>(posts: readonly T[], workSlug: string): T[] {
  return getRecentPosts(posts.filter(({ data }) => data.relatedWork === workSlug));
}

const seasons = ['冬', '秋', '夏', '春'] as const;
type Season = typeof seasons[number];

function seasonForMonth(month: number): Season {
  if (month < 2 || month === 11) return '冬';
  if (month < 5) return '春';
  if (month < 8) return '夏';
  return '秋';
}

/** Use calendar years and UTC months so build machines agree on season boundaries. */
export function groupPostsByYearSeason<T extends PostData>(posts: readonly T[]) {
  const years = new Map<number, Map<Season, T[]>>();

  for (const post of getRecentPosts(posts)) {
    const year = post.data.publishedAt.getUTCFullYear();
    const season = seasonForMonth(post.data.publishedAt.getUTCMonth());
    let bySeason = years.get(year);
    if (!bySeason) years.set(year, (bySeason = new Map()));
    let entries = bySeason.get(season);
    if (!entries) bySeason.set(season, (entries = []));
    entries.push(post);
  }

  return Array.from(years, ([year, bySeason]) => ({
    year,
    seasons: seasons.flatMap((season) => {
      const entries = bySeason.get(season);
      return entries ? [{ season, posts: entries }] : [];
    }),
  }));
}

function countPostLabels(
  posts: readonly PostData[],
  getLabels: (data: PostFrontmatter) => readonly string[],
): [string, number][] {
  const counts = new Map<string, number>();
  for (const { data } of posts) {
    if (data.draft) continue;
    for (const label of new Set(getLabels(data))) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return [...counts].sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b, 'zh'));
}

export function getAllTags(posts: readonly PostData[]) {
  return countPostLabels(posts, (data) => data.tags).map(([tag, count]) => ({ tag, count }));
}

export function getAllCategories(posts: readonly PostData[]) {
  return countPostLabels(posts, (data) => data.category ? [data.category] : [])
    .map(([category, count]) => ({ category, count }));
}

export function buildRssItems(posts: readonly PostData[], siteUrl: string | URL): RSSFeedItem[] {
  return getRecentPosts(posts).map(({ data }) => ({
    title: data.title,
    link: new URL(`/archives/${data.slug}`, siteUrl).href,
    pubDate: data.publishedAt,
    ...(data.summary ? { description: data.summary } : {}),
  }));
}

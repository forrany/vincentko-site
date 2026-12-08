import type { RSSFeedItem } from '@astrojs/rss';
import type { PostFrontmatter, WorkFrontmatter } from './schemas';
import { formatIsoDate } from './text';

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

/* -------------------------------------------------------------------------- */
/* Works: filter kinds                                                         */
/* -------------------------------------------------------------------------- */

/** The three /works filters. Open source comes from `group`; the rest from `kind`. */
export type WorkKind = 'product' | 'open-source' | 'fde';

/** Filter order and labels, as shown on /works. */
export const WORK_KINDS: readonly { kind: WorkKind; label: string }[] = [
  { kind: 'product', label: '独立产品' },
  { kind: 'open-source', label: '开源项目' },
  { kind: 'fde', label: '商业交付' },
];

export function getWorkKind(data: Pick<WorkFrontmatter, 'group' | 'kind'>): WorkKind {
  if (data.group === 'open-source') return 'open-source';
  return data.kind === 'fde' ? 'fde' : 'product';
}

export function getWorkKindLabel(kind: WorkKind): string {
  return WORK_KINDS.find((entry) => entry.kind === kind)?.label ?? kind;
}

/** All works in featured order, featured ones first (Weaver leads). */
export function sortWorks<T extends WorkData>(works: readonly T[]): T[] {
  return [...works].sort(
    (a, b) =>
      Number(b.data.featured) - Number(a.data.featured) ||
      byFeaturedOrder(a, b) ||
      b.data.publishedAt.getTime() - a.data.publishedAt.getTime()
  );
}

export function findWork<T extends WorkData>(works: readonly T[], slug: string | undefined): T | undefined {
  return slug ? works.find(({ data }) => data.slug === slug) : undefined;
}

/* -------------------------------------------------------------------------- */
/* Posts: chronology                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Published posts grouped by calendar year, newest first. Years follow the
 * Asia/Shanghai dates the pages display, so a post never sits under one year
 * while showing a date from the next.
 */
export function groupPostsByYear<T extends PostData>(posts: readonly T[]): { year: number; posts: T[] }[] {
  const years = new Map<number, T[]>();
  for (const post of getRecentPosts(posts)) {
    const year = Number((formatIsoDate(post.data.publishedAt) ?? '').slice(0, 4));
    let entries = years.get(year);
    if (!entries) years.set(year, (entries = []));
    entries.push(post);
  }
  return Array.from(years, ([year, entries]) => ({ year, posts: entries }));
}

/**
 * Chronological neighbours of a published post: `previous` is the next older
 * post, `next` the next newer one. Drafts are skipped; unknown slugs get neither.
 */
export function getAdjacentPosts<T extends PostData>(
  posts: readonly T[],
  slug: string
): { previous?: T; next?: T } {
  const published = getRecentPosts(posts);
  const index = published.findIndex(({ data }) => data.slug === slug);
  if (index < 0) return {};
  const next = published[index - 1];
  const previous = published[index + 1];
  return { ...(previous ? { previous } : {}), ...(next ? { next } : {}) };
}

/** Serial number of every published post, counting from the oldest (1). */
export function getPostSerials(posts: readonly PostData[]): Map<string, number> {
  const published = getRecentPosts(posts);
  return new Map(published.map(({ data }, index) => [data.slug, published.length - index]));
}

/* -------------------------------------------------------------------------- */
/* Tags & categories                                                           */
/* -------------------------------------------------------------------------- */

/**
 * URL segment for a tag or category. The label itself is kept, Chinese and
 * case included, so `/tags/前端开发` and `/tags/Node.js` read naturally once
 * decoded. Whitespace and characters that cannot live inside a single path
 * segment or a portable file name fold into `-`; `#` and `%` are spelled out
 * so `C#` does not collapse into `C`.
 */
export function termSlug(label: string): string {
  const slug = label
    .normalize('NFC')
    .trim()
    .replace(/#/g, '-sharp')
    .replace(/%/g, '-percent')
    .replace(/[\s/\\?:*"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) return '-';
  // `.` and `..` would resolve to the parent directory.
  return /^\.+$/.test(slug) ? slug.replace(/\./g, '-') : slug;
}

export const tagPath = (label: string) => `/tags/${encodeURIComponent(termSlug(label))}`;
export const categoryPath = (label: string) => `/categories/${encodeURIComponent(termSlug(label))}`;

export interface TermEntry<T> {
  /** Display label (the most used spelling when several fold to one slug). */
  name: string;
  slug: string;
  count: number;
  /** Published posts carrying the term, newest first. */
  posts: T[];
}

function buildTermIndex<T extends PostData>(
  posts: readonly T[],
  getLabels: (data: PostFrontmatter) => readonly string[]
): TermEntry<T>[] {
  const terms = new Map<string, { spellings: Map<string, number>; posts: T[] }>();
  for (const post of getRecentPosts(posts)) {
    const seen = new Set<string>();
    for (const label of getLabels(post.data)) {
      const slug = termSlug(label);
      if (seen.has(slug)) continue;
      seen.add(slug);
      let term = terms.get(slug);
      if (!term) terms.set(slug, (term = { spellings: new Map(), posts: [] }));
      term.spellings.set(label, (term.spellings.get(label) ?? 0) + 1);
      term.posts.push(post);
    }
  }
  return Array.from(terms, ([slug, { spellings, posts: entries }]) => {
    const [name = slug] = [...spellings].sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b, 'zh'))[0] ?? [];
    return { name, slug, count: entries.length, posts: entries };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
}

/** Every tag used by published posts, most used first. */
export function getTagIndex<T extends PostData>(posts: readonly T[]): TermEntry<T>[] {
  return buildTermIndex(posts, (data) => data.tags);
}

/** Every category used by published posts, most used first. */
export function getCategoryIndex<T extends PostData>(posts: readonly T[]): TermEntry<T>[] {
  return buildTermIndex(posts, (data) => (data.category ? [data.category] : []));
}

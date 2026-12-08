import { SITE_TIME_ZONE } from './text';

/** Site-wide identity and links. Header, footer, layout and future pages read from here. */
export const SITE = {
  name: '闻｜言',
  author: 'Vincent Ko',
  url: 'https://vincentko.top',
  description:
    'Vincent Ko 的个人站点，记录前端与 AI-Ops 工程、独立产品与开源作品，以及日常随想。',
  locale: 'zh-CN',
  timeZone: SITE_TIME_ZONE,
  email: 'im.vincentko@gmail.com',
  rss: '/rss.xml',
  social: {
    github: { label: 'GitHub', handle: 'forrany', url: 'https://github.com/forrany' },
    x: { label: 'X', handle: '@im_vincent_ko', url: 'https://x.com/im_vincent_ko' },
  },
} as const;

export interface NavItem {
  readonly href: string;
  readonly label: string;
  /** Path prefixes owned by this section. `/` only ever matches the home page itself. */
  readonly match: readonly string[];
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/', label: '首页', match: ['/'] },
  { href: '/works', label: '作品', match: ['/works'] },
  { href: '/posts', label: '文章', match: ['/posts', '/archives', '/tags', '/categories'] },
  { href: '/musings', label: '随想', match: ['/musings'] },
  { href: '/timeline', label: '归档', match: ['/timeline'] },
  { href: '/about', label: '关于', match: ['/about'] },
];

/**
 * Normalizes a request path the way Cloudflare Pages serves it: no query or hash,
 * no `index.html` / `.html` suffix, and no trailing slash except for the root.
 */
export function normalizePathname(pathname: string): string {
  let path = pathname.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

/** Returns the `href` of the primary nav section that owns `pathname`, if any. */
export function getActiveNavHref(
  pathname: string,
  items: readonly NavItem[] = NAV_ITEMS
): string | null {
  const path = normalizePathname(pathname);
  const owner = items.find((item) =>
    item.match.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
  );
  return owner?.href ?? null;
}

/**
 * Absolute canonical URL for a page. Trailing slashes are dropped so legacy Halo
 * links (`/archives/<slug>`) remain the canonical form.
 */
export function buildCanonicalUrl(path: string, site: string | URL = SITE.url): string {
  if (/^https?:\/\//i.test(path)) {
    const absolute = new URL(path);
    return new URL(normalizePathname(absolute.pathname), absolute.origin).href;
  }
  return new URL(normalizePathname(path), site).href;
}

/** `作品` → `作品 · 闻｜言`; the home page (or a blank title) gets `闻｜言 · Vincent Ko`. */
export function formatPageTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed || trimmed === SITE.name) return `${SITE.name} · ${SITE.author}`;
  if (trimmed.includes(SITE.name)) return trimmed;
  return `${trimmed} · ${SITE.name}`;
}

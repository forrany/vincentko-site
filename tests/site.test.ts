import { describe, it, expect } from 'vitest';
import {
  NAV_ITEMS,
  SITE,
  buildCanonicalUrl,
  formatPageTitle,
  getActiveNavHref,
} from '../src/lib/site';

describe('NAV_ITEMS', () => {
  it('lists the six primary sections in display order', () => {
    expect(NAV_ITEMS.map((item) => [item.label, item.href])).toEqual([
      ['首页', '/'],
      ['作品', '/works'],
      ['文章', '/posts'],
      ['随想', '/musings'],
      ['归档', '/timeline'],
      ['关于', '/about'],
    ]);
  });
});

describe('getActiveNavHref', () => {
  it.each([
    ['/', '/'],
    ['/index.html', '/'],
    ['/works', '/works'],
    ['/works/', '/works'],
    ['/works/weaver', '/works'],
    ['/posts', '/posts'],
    ['/archives/waffo-payment-retro', '/posts'],
    ['/archives/waffo-payment-retro/', '/posts'],
    ['/tags/astro', '/posts'],
    ['/categories/%E5%B7%A5%E7%A8%8B', '/posts'],
    ['/musings', '/musings'],
    ['/timeline', '/timeline'],
    ['/about', '/about'],
    ['/about.html', '/about'],
  ])('marks %s as belonging to %s', (pathname, expected) => {
    expect(getActiveNavHref(pathname)).toBe(expected);
  });

  it('does not treat a shared prefix as the same section', () => {
    expect(getActiveNavHref('/workshop')).toBeNull();
    expect(getActiveNavHref('/postscript')).toBeNull();
    expect(getActiveNavHref('/archives-old')).toBeNull();
  });

  it('returns null for pages outside the primary navigation', () => {
    expect(getActiveNavHref('/404')).toBeNull();
    expect(getActiveNavHref('/search-index.json')).toBeNull();
  });
});

describe('buildCanonicalUrl', () => {
  const site = 'https://vincentko.top';

  it('drops trailing slashes so legacy /archives/<slug> stays canonical', () => {
    expect(buildCanonicalUrl('/archives/waffo-payment-retro/', site)).toBe(
      'https://vincentko.top/archives/waffo-payment-retro'
    );
  });

  it('keeps the root as a single slash', () => {
    expect(buildCanonicalUrl('/', site)).toBe('https://vincentko.top/');
    expect(buildCanonicalUrl('/index.html', site)).toBe('https://vincentko.top/');
  });

  it('strips index.html / .html suffixes, query strings and hashes', () => {
    expect(buildCanonicalUrl('/about/index.html', site)).toBe('https://vincentko.top/about');
    expect(buildCanonicalUrl('/about.html', site)).toBe('https://vincentko.top/about');
    expect(buildCanonicalUrl('/posts?tag=astro#top', site)).toBe('https://vincentko.top/posts');
  });

  it('accepts paths without a leading slash', () => {
    expect(buildCanonicalUrl('works/weaver', site)).toBe('https://vincentko.top/works/weaver');
  });

  it('percent-encodes CJK paths exactly once', () => {
    const encoded = 'https://vincentko.top/categories/%E5%B7%A5%E7%A8%8B';
    expect(buildCanonicalUrl('/categories/工程', site)).toBe(encoded);
    expect(buildCanonicalUrl('/categories/%E5%B7%A5%E7%A8%8B', site)).toBe(encoded);
  });

  it('defaults to the configured site origin', () => {
    expect(buildCanonicalUrl('/about')).toBe(`${SITE.url}/about`);
  });
});

describe('formatPageTitle', () => {
  it('appends the site name to page titles', () => {
    expect(formatPageTitle('作品')).toBe('作品 · 闻｜言');
  });

  it('uses "site name · author" for the home page or a blank title', () => {
    expect(formatPageTitle('闻｜言')).toBe('闻｜言 · Vincent Ko');
    expect(formatPageTitle('   ')).toBe('闻｜言 · Vincent Ko');
  });

  it('leaves titles that already contain the site name untouched', () => {
    expect(formatPageTitle('闻｜言 · 2026 年度回顾')).toBe('闻｜言 · 2026 年度回顾');
  });
});

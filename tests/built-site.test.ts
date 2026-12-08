import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { getAllCategories, getAllTags, termSlug } from '../src/lib/content';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const POSTS_DIR = join(ROOT, 'src/content/posts');
const WORKS_DIR = join(ROOT, 'src/content/works');

function readFrontmatter(filePath: string): Record<string, unknown> {
  const raw = readFileSync(filePath, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match?.[1]) throw new Error(`Missing frontmatter in ${filePath}`);
  return parseYaml(match[1]) as Record<string, unknown>;
}

const posts = readdirSync(POSTS_DIR)
  .filter((file) => /\.(md|mdx)$/.test(file))
  .map((file) => ({
    id: file,
    data: postFrontmatterSchema.parse(readFrontmatter(join(POSTS_DIR, file))),
  }))
  .filter(({ data }) => !data.draft);

const works = readdirSync(WORKS_DIR)
  .filter((file) => /\.(md|mdx)$/.test(file))
  .map((file) => ({
    id: file,
    data: workFrontmatterSchema.parse(readFrontmatter(join(WORKS_DIR, file))),
  }));

const CHINESE_SLUGS = [
  'generator异步原理',
  'juypternotebook前端二次开发',
  '一篇帮你彻底弄懂nodejs中的buffer',
  '小米路由器r3g刷机指南',
  '树莓派创建热点与node脚本自动启动',
  '浅尝辄止react是如何工作的',
] as const;

const GITHUB_README_LEGACY_SLUGS = [
  'vibe-coding-in-frontend',
  'process_git_with_node.js',
  'Linux-Swap-Sapce',
  'ssh-login-issue',
  'patch-package-use',
] as const;

function resolveBuiltHtml(route: string): string {
  const normalized = route === '/' ? '' : route.replace(/^\/|\/$/g, '');
  if (!normalized) return join(DIST, 'index.html');
  const fileFormat = join(DIST, `${normalized}.html`);
  if (existsSync(fileFormat)) return fileFormat;
  return join(DIST, normalized, 'index.html');
}

function walkHtmlFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkHtmlFiles(full));
    else if (entry.name.endsWith('.html')) results.push(full);
  }
  return results;
}

function resolveDistTarget(pathname: string): string | null {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded === '/') {
    const index = join(DIST, 'index.html');
    return existsSync(index) ? index : null;
  }
  const rel = decoded.replace(/^\/|\/$/g, '');
  for (const candidate of [join(DIST, rel), join(DIST, `${rel}.html`), join(DIST, rel, 'index.html')]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function collectIds(html: string): Set<string> {
  // Require whitespace before `id=` so attributes like `data-toc-id="..."` are never matched.
  return new Set([...html.matchAll(/\s+id=["']([^"']+)["']/gi)].map((match) => match[1] ?? ''));
}

describe('built site artifacts (dist/)', () => {
  it('emits all core pages, feeds, search index, and sitemap', () => {
    expect(existsSync(DIST)).toBe(true);

    const staticPages = [
      '/',
      '/works',
      '/posts',
      '/timeline',
      '/tags',
      '/categories',
      '/musings',
      '/about',
    ];
    for (const route of staticPages) {
      expect(existsSync(resolveBuiltHtml(route)), `Missing built page for ${route}`).toBe(true);
    }

    for (const artifact of [
      '404.html',
      'rss.xml',
      'feed.xml',
      'search-index.json',
      'sitemap-index.xml',
      'sitemap-0.xml',
    ]) {
      expect(existsSync(join(DIST, artifact)), `Missing built artifact ${artifact}`).toBe(true);
    }
  });

  it('emits all 31 /archives/<slug>.html files including 6 Chinese slugs and 5 GitHub README legacy slugs', () => {
    expect(posts).toHaveLength(31);

    for (const slug of [...CHINESE_SLUGS, ...GITHUB_README_LEGACY_SLUGS]) {
      expect(
        existsSync(join(DIST, 'archives', `${slug}.html`)),
        `Missing /archives/${slug}.html`
      ).toBe(true);
    }

    for (const { data } of posts) {
      const file = join(DIST, 'archives', `${data.slug}.html`);
      expect(existsSync(file), `Missing /archives/${data.slug}.html`).toBe(true);

      const html = readFileSync(file, 'utf8');
      expect(html).toContain('property="og:type" content="article"');
      // Only the template's article title should be an <h1>; Markdown # headings are demoted.
      expect(html.match(/<h1\b/gi)).toHaveLength(1);
      expect(html).not.toContain('data-toc-id="footnote-label"');
    }
  });

  it('emits all 5 /works/<slug>.html pages and all tag/category routes', () => {
    expect(works).toHaveLength(5);

    for (const { data } of works) {
      expect(
        existsSync(join(DIST, 'works', `${data.slug}.html`)),
        `Missing /works/${data.slug}.html`
      ).toBe(true);
    }

    for (const { category } of getAllCategories(posts)) {
      const slug = termSlug(category);
      expect(
        existsSync(join(DIST, 'categories', `${slug}.html`)),
        `Missing /categories/${slug}.html`
      ).toBe(true);
    }

    for (const { tag } of getAllTags(posts)) {
      const slug = termSlug(tag);
      expect(existsSync(join(DIST, 'tags', `${slug}.html`)), `Missing /tags/${slug}.html`).toBe(
        true
      );
    }
  });

  it('marks every external image in built post HTML with referrerpolicy="no-referrer" and body images with loading="lazy"', () => {
    let externalImages = 0;
    let bodyExternalImages = 0;

    for (const { data } of posts) {
      const html = readFileSync(join(DIST, 'archives', `${data.slug}.html`), 'utf8');
      for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
        const tag = match[0];
        if (!/\bsrc=["']https?:\/\//i.test(tag)) continue;
        externalImages += 1;
        expect(tag, `Missing no-referrer on ${data.slug}`).toMatch(
          /\breferrerpolicy=["']no-referrer["']/i
        );
      }

      const proseStart = html.indexOf('data-article-prose');
      expect(proseStart, `Missing data-article-prose in ${data.slug}`).toBeGreaterThan(-1);
      const proseHtml = html.slice(proseStart);
      for (const match of proseHtml.matchAll(/<img\b[^>]*>/gi)) {
        const tag = match[0];
        if (!/\bsrc=["']https?:\/\//i.test(tag)) continue;
        bodyExternalImages += 1;
        expect(tag, `Missing no-referrer in prose of ${data.slug}`).toMatch(
          /\breferrerpolicy=["']no-referrer["']/i
        );
        expect(tag, `Missing lazy loading in prose of ${data.slug}`).toMatch(
          /\bloading=["']lazy["']/i
        );
      }
    }

    expect(externalImages).toBeGreaterThan(0);
    expect(bodyExternalImages).toBeGreaterThan(0);
  });

  it('keeps bilin-aside free of screenshots, covers, and undisclosed technical claims', () => {
    const html = readFileSync(join(DIST, 'works', 'bilin-aside.html'), 'utf8');
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toContain('og:image');
    expect(html).not.toMatch(/\b(Electron|Tauri|Supabase|OpenAI|Anthropic|Claude)\b/i);
    expect(html).toContain('FDE 商业交付 · 闭源');
  });

  it('keeps RSS feeds, sitemap, and search index consistent with built content', () => {
    const rss = readFileSync(join(DIST, 'rss.xml'), 'utf8');
    const feed = readFileSync(join(DIST, 'feed.xml'), 'utf8');
    expect(rss).toBe(feed);
    expect(rss.match(/<item>/g)).toHaveLength(31);

    const sitemap = readFileSync(join(DIST, 'sitemap-0.xml'), 'utf8');
    expect(sitemap).toContain('<loc>https://vincentko.top/archives/vibe-coding-in-frontend</loc>');
    expect(sitemap).toContain('<loc>https://vincentko.top/works/weaver</loc>');
    // Ensure trailingSlash: 'never' holds across all archive URLs.
    expect(sitemap).not.toMatch(/\/archives\/[^<]+\/<\/loc>/);

    const searchIndex = JSON.parse(readFileSync(join(DIST, 'search-index.json'), 'utf8')) as Array<{
      type: string;
    }>;
    expect(searchIndex.filter((item) => item.type === 'post')).toHaveLength(31);
    expect(searchIndex.filter((item) => item.type === 'work')).toHaveLength(5);
  });

  it('has zero broken internal links, unexpected relative links, or missing fragment anchors across all built HTML', () => {
    const htmlFiles = walkHtmlFiles(DIST);
    expect(htmlFiles.length).toBeGreaterThan(80);

    const idCache = new Map<string, Set<string>>();
    const getIds = (filePath: string) => {
      let cached = idCache.get(filePath);
      if (!cached) {
        cached = collectIds(readFileSync(filePath, 'utf8'));
        idCache.set(filePath, cached);
      }
      return cached;
    };

    const broken: string[] = [];

    for (const file of htmlFiles) {
      const html = readFileSync(file, 'utf8');
      const ids = getIds(file);
      const label = relative(DIST, file);

      for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
        const href = (match[1] ?? '').trim();
        if (!href || /^(mailto:|tel:)/i.test(href)) continue;

        let internalHref: string | null = null;
        if (/^https?:\/\//i.test(href)) {
          let parsed: URL;
          try {
            parsed = new URL(href);
          } catch {
            broken.push(`${label}: invalid URL ${href}`);
            continue;
          }
          if (parsed.hostname !== 'vincentko.top') continue;
          internalHref = `${parsed.pathname}${parsed.hash}`;
        } else if (href.startsWith('#')) {
          let frag = href.slice(1);
          try {
            frag = decodeURIComponent(frag);
          } catch {
            broken.push(`${label}: invalid encoded anchor ${href}`);
            continue;
          }
          if (frag && !ids.has(frag)) {
            broken.push(`${label}: broken fragment anchor ${href}`);
          }
          continue;
        } else if (href.startsWith('/')) {
          internalHref = href;
        } else {
          broken.push(`${label}: unexpected relative href ${href}`);
          continue;
        }

        if (internalHref !== null) {
          const [rawPath = '/', rawHash] = internalHref.split('#', 2);
          const cleanPath = rawPath.split('?', 1)[0] ?? '/';
          const target = resolveDistTarget(cleanPath);
          if (!target) {
            broken.push(`${label}: broken internal link ${href}`);
            continue;
          }
          if (rawHash && target.endsWith('.html')) {
            let frag = rawHash;
            try {
              frag = decodeURIComponent(rawHash);
            } catch {
              broken.push(`${label}: invalid encoded cross-page anchor ${href}`);
              continue;
            }
            if (!getIds(target).has(frag)) {
              broken.push(`${label}: broken cross-page anchor ${href}`);
            }
          }
        }
      }
    }

    expect(broken).toEqual([]);
  });
});

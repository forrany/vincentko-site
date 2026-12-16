import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Window, type HTMLButtonElement } from 'happy-dom';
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
  it('includes the shared favicons and system theme colors on every HTML page', () => {
    const links = [
      '<link rel="icon" href="/favicon.ico" sizes="32x32">',
      '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">',
    ];
    for (const file of walkHtmlFiles(DIST)) {
      const head = readFileSync(file, 'utf8').split('</head>')[0]!;
      const icons = head.match(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g);
      expect(icons, file).toEqual(links);
      expect(head, file).toContain('<meta name="theme-color" content="#FAFAFA" media="(prefers-color-scheme: light)">');
      expect(head, file).toContain('<meta name="theme-color" content="#111113" media="(prefers-color-scheme: dark)">');
    }
    for (const asset of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']) {
      expect(readFileSync(join(DIST, asset))).toEqual(readFileSync(join(ROOT, 'public', asset)));
    }
  });

  it('renders the anchored comment form on every published article', () => {
    for (const { data } of posts) {
      const html = readFileSync(resolveBuiltHtml(`/archives/${data.slug}`), 'utf8');
      expect(html, data.slug).toContain('id="comments"');
      expect(html, data.slug).toContain('data-comment-form');
      expect(html, data.slug).not.toContain('giscus.app');
      expect(html, data.slug).not.toContain('评论区还在接入 GitHub Discussions');
    }
  });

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

  it('publishes only the approved Aside product screenshot without student or customer contact data', () => {
    const html = readFileSync(join(DIST, 'works', 'bilin-aside.html'), 'utf8');
    expect(html).toContain('<meta property="og:image" content="https://vincentko.top/works/bilin-aside/cover.png">');
    const main = html.match(/<main\b[^>]*>([\s\S]+?)<\/main>/)?.[1] ?? '';
    expect(main.match(/<img\b[^>]*>/g)).toEqual([expect.stringContaining('src="/works/bilin-aside/cover.png"')]);
    expect(main).toContain('FDE 商业交付 · 闭源');
    expect(main).toContain('data-kind="fde"');
    expect(main).not.toMatch(/mailto:|tel:|[\w.+%-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b|(?:学生|家长|客户)(?:姓名|电话|邮箱|微信|身份证号)\s*[:：]/i);
    expect(readFileSync(join(DIST, 'works/bilin-aside/cover.png'))
      .equals(readFileSync(join(ROOT, 'public/works/bilin-aside/cover.png')))).toBe(true);
  });

  it('showcases both product covers and keeps the remaining homepage work cards in one grid', () => {
    const window = new Window({ url: 'https://vincentko.top/works?kind=fde' });
    const read = (path: string) => {
      const template = window.document.createElement('template');
      template.innerHTML = readFileSync(join(DIST, path), 'utf8');
      return template.content;
    };
    try {
      const home = read('index.html');
      const listing = read('works.html');
      for (const [page, slot] of [[home, '.works-lead-slot'], [listing, '[data-works-group="product-fde"]']] as const) {
        const leads = [...page.querySelectorAll(`${slot} .work-lead`)];
        expect(leads.map((lead) => lead.querySelector('img')?.getAttribute('src'))).toEqual([
          '/works/weaver/cover.png', '/works/bilin-aside/cover.png',
        ]);
        expect(leads[0]?.querySelector('img')?.getAttribute('fetchpriority')).toBe('high');
        expect(leads[1]?.querySelector('img')?.getAttribute('loading')).toBe('lazy');
        expect(leads[1]?.querySelector('a.btn-primary[href="/works/bilin-aside"]')?.textContent.trim()).toBe('了解更多');
      }
      expect(home.querySelectorAll('.works-grid .work-card[data-kind="open-source"]')).toHaveLength(3);
      expect(home.querySelector('.home-musings-box astro-island')?.getAttribute('client')).toBe('idle');
      expect(home.querySelector('.hero-eyebrow')).toBeNull();
      expect(home.querySelector('.hero-bio')?.textContent.trim()).toBe(
        '独立做 Chrome 扩展 Weaver，帮团队把桌面 AI Agent 做到落地，也维护和参与几个开源项目。这里放我的作品、工程长文与日常随想。',
      );
      expect([...listing.querySelectorAll('[data-works-lead] [data-work-item]')].map((work) => work.getAttribute('data-kind')))
        .toEqual(['product', 'fde']);

      const filterScript = [...listing.querySelectorAll('script')]
        .find((script) => script.textContent.includes('[data-works-filter]'))?.textContent;
      expect(filterScript).toBeTruthy();
      new Function('document', 'window', filterScript!)(listing, window);
      const visibleKinds = () => [...listing.querySelectorAll('[data-work-item]:not([hidden])')]
        .map((work) => work.getAttribute('data-kind'));
      expect(visibleKinds()).toEqual(['fde']);
      expect(listing.querySelectorAll('[data-works-lead]:not([hidden])')).toHaveLength(1);
      for (const [filter, expected] of [
        ['open-source', ['open-source', 'open-source', 'open-source']],
        ['product', ['product']],
        ['all', ['product', 'fde', 'open-source', 'open-source', 'open-source']],
      ] as const) {
        listing.querySelector<HTMLButtonElement>(`button[data-filter="${filter}"]`)?.click();
        expect(visibleKinds()).toEqual(expected);
      }
    } finally {
      window.close();
    }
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

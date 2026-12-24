import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Window, type HTMLButtonElement } from 'happy-dom';
import { afterAll, describe, expect, it } from 'vitest';
import { getWorkKind, termSlug } from '../src/lib/content';
import { SEARCH_SUMMARY_MAX_LENGTH, type SearchEntry } from '../src/lib/search';
import { formatIsoDate, markdownToPlainText, truncateText } from '../src/lib/text';
import { publishedPosts as posts, sourceWorks as works } from './fixtures/source-content';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const SITE = 'https://vincentko.top';
const INDEXABLE_CORE = ['/', '/works', '/posts', '/timeline', '/musings', '/about'];
const CORE_PAGES = [...INDEXABLE_CORE, '/tags', '/categories'];
const window = new Window({ url: `${SITE}/works?kind=fde` });
afterAll(() => window.close());

const postPath = (slug: string) => `/archives/${slug}`;
const workPath = (slug: string) => `/works/${slug}`;
type Link = [path: string, title: string];
const postLinks = (entries: typeof posts): Link[] => entries.map(({ data }) => [postPath(data.slug), data.title.trim()]);
const workLinks: Link[] = works.map(({ data }) => [workPath(data.slug), data.title.trim()]);
const compareByPath = ([a]: Link, [b]: Link) => a.localeCompare(b);

function readPage(route: string) {
  const template = window.document.createElement('template');
  template.innerHTML = readFileSync(resolveBuiltHtml(route), 'utf8');
  return template.content;
}

function assertListing(route: string, selector: string, expected: Link[]) {
  const links = [...readPage(route).querySelectorAll(selector)].map((link): Link => {
    link.querySelector('.timeline-lang')?.remove();
    return [decodeURIComponent(link.getAttribute('href')!), link.textContent.trim()];
  });
  expect(links.sort(compareByPath), route).toEqual([...expected].sort(compareByPath));
}

function expectRoutes(section: string, expected: string[]) {
  const dir = join(DIST, section);
  const routes = existsSync(dir) ? readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map(({ name }) => `/${section}/${name.slice(0, -'.html'.length)}`) : [];
  expect(routes.sort(), `built ${section} detail routes`).toEqual([...expected].sort());
}

function termPosts(labels: (post: (typeof posts)[number]) => string[]) {
  const entries = new Map<string, typeof posts>();
  for (const post of posts) {
    for (const slug of new Set(labels(post).map(termSlug))) {
      if (!entries.has(slug)) entries.set(slug, []);
      entries.get(slug)!.push(post);
    }
  }
  return entries;
}

const taxonomy = {
  tags: termPosts(({ data }) => data.tags),
  categories: termPosts(({ data }) => data.category ? [data.category] : []),
};

function xmlText(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map((match) => {
    const text = window.document.createElement('textarea');
    text.innerHTML = match[1]!;
    return text.value;
  });
}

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
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
  }
  return null;
}

function collectIds(html: string): Set<string> {
  // Require whitespace before `id=` so attributes like `data-toc-id="..."` are never matched.
  return new Set([...html.matchAll(/\s+id=["']([^"']+)["']/gi)].map((match) => match[1] ?? ''));
}

describe('built site artifacts (dist/)', () => {
  it('publishes the crawler policy and sitemap URL in robots.txt', () => {
    const lines = readFileSync(join(DIST, 'robots.txt'), 'utf8').split(/\r?\n/);
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Allow: /');
    expect(lines).toContain(`Sitemap: ${SITE}/sitemap-index.xml`);
  });

  it.each(['/', '/works', workPath('awesome-ollama-server')])('links to the Ollama demo on %s', (route) => {
    const link = readPage(route).querySelector('a[href="https://ollama.vincentko.top/"]');
    expect(link?.textContent).toContain('在线体验');
  });

  it('keeps the admin page dynamic and out of the public indexes', () => {
    expect(existsSync(resolveBuiltHtml('/admin'))).toBe(false);
    expect(JSON.parse(readFileSync(join(DIST, '_routes.json'), 'utf8')).include).toContain('/admin');
    for (const file of readdirSync(DIST).filter((name) => /^sitemap.*\.xml$/.test(name) || name === 'search-index.json')) {
      expect(readFileSync(join(DIST, file), 'utf8')).not.toMatch(/(?:\/admin(?:[/"?<]|$)|\/api\/admin\b)/);
    }
  });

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

    for (const route of CORE_PAGES) {
      expect(existsSync(resolveBuiltHtml(route)), `Missing built page for ${route}`).toBe(true);
    }

    for (const artifact of [
      '404.html',
      'rss.xml',
      'feed.xml',
      'search-index.json',
      'sitemap-index.xml',
    ]) {
      expect(existsSync(join(DIST, artifact)), `Missing built artifact ${artifact}`).toBe(true);
    }
  });

  it('emits exactly the published post and work details with current titles', () => {
    expectRoutes('archives', posts.map(({ data }) => postPath(data.slug)));
    expectRoutes('works', works.map(({ data }) => workPath(data.slug)));

    for (const [route, title] of [...postLinks(posts), ...workLinks]) {
      const page = readPage(route);
      const isPost = route.startsWith('/archives/');
      const headings = page.querySelectorAll(isPost ? 'h1' : 'h1.work-title');
      expect(headings, route).toHaveLength(1);
      const heading = headings[0]!;
      heading.querySelector('.article-lang')?.remove();
      expect(heading.textContent.trim(), route).toBe(title);
      if (isPost) {
        expect(page.querySelector('meta[property="og:type"]')?.getAttribute('content'), route).toBe('article');
        expect(page.querySelector('[data-toc-id="footnote-label"]'), route).toBeNull();
      }
    }
  });

  it('lists the current published posts and works on each content landing page', () => {
    assertListing('/posts', 'a.post-link', postLinks(posts));
    assertListing('/timeline', 'a.timeline-link', postLinks(posts));
    assertListing('/works', '[data-work-item] .work-title a', workLinks);
    assertListing('/', '.work-title a', workLinks);

    const recent = [...posts].sort((a, b) => +b.data.publishedAt - +a.data.publishedAt);
    const cutoff = recent[4]?.data.publishedAt.getTime() ?? -Infinity;
    const home = [...readPage('/').querySelectorAll('a.post-link')];
    // Posts tied at the fifth position may be returned in any source-file order.
    const eligible = new Map(postLinks(recent.filter(({ data }) => +data.publishedAt >= cutoff)));
    const listed = home.map((link) => link.getAttribute('href')!);
    expect(new Set(listed).size).toBe(Math.min(5, posts.length));
    expect(listed).toHaveLength(Math.min(5, posts.length));
    for (const link of home) expect(link.textContent.trim()).toBe(eligible.get(link.getAttribute('href')!));
    for (const { data } of recent.filter(({ data }) => +data.publishedAt > cutoff)) {
      expect(listed).toContain(postPath(data.slug));
    }
  });

  it.each(Object.entries(taxonomy))('lists exactly the current %s and their published posts', (section, terms) => {
    const routes = [...terms.keys()].map((slug) => `/${section}/${slug}`);
    expectRoutes(section, routes);
    const links = [...readPage(`/${section}`).querySelectorAll(`a[href^="/${section}/"]`)]
      .map((link) => decodeURIComponent(link.getAttribute('href')!));
    expect(links.sort()).toEqual(routes.sort());

    for (const [slug, entries] of terms) {
      assertListing(`/${section}/${slug}`, 'a.post-link', postLinks(entries));
    }
  });

  it('marks every external image in built post HTML with referrerpolicy="no-referrer" and body images with loading="lazy"', () => {
    for (const { data } of posts) {
      const html = readFileSync(join(DIST, 'archives', `${data.slug}.html`), 'utf8');
      for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
        const tag = match[0];
        if (!/\bsrc=["']https?:\/\//i.test(tag)) continue;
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
        expect(tag, `Missing no-referrer in prose of ${data.slug}`).toMatch(
          /\breferrerpolicy=["']no-referrer["']/i
        );
        expect(tag, `Missing lazy loading in prose of ${data.slug}`).toMatch(
          /\bloading=["']lazy["']/i
        );
      }
    }
  });

  it('retains the Aside privacy checks whenever that work is published', () => {
    const aside = works.find(({ data }) => data.slug === 'bilin-aside');
    if (!aside) return;
    const page = readPage(workPath(aside.data.slug));
    const main = page.querySelector('main')!;
    const cover = aside.data.cover;
    expect([...main.querySelectorAll('img')].map((img) => img.getAttribute('src')))
      .toEqual(cover ? [cover] : []);
    if (cover) {
      expect(page.querySelector('meta[property="og:image"]')?.getAttribute('content'))
        .toBe(new URL(cover, SITE).href);
      if (cover.startsWith('/')) {
        expect(readFileSync(join(DIST, cover))).toEqual(readFileSync(join(ROOT, 'public', cover)));
      }
    }
    expect(main.innerHTML).not.toMatch(/mailto:|tel:|[\w.+%-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b|(?:学生|家长|客户)(?:姓名|电话|邮箱|微信|身份证号)\s*[:：]/i);
  });

  it('showcases covers and filters the works listing by kind', () => {
    const home = readPage('/');
    const listing = readPage('/works');
    const homeLeads = works.filter(({ data }) => data.featured && data.cover);
    const listingLeads = works.filter(({ data }) => data.group === 'product-fde' && data.cover);
    for (const [page, leads] of [[home, homeLeads], [listing, listingLeads]] as const) {
      const covers = [...page.querySelectorAll('.work-lead img')];
      expect(covers.map((img) => img.getAttribute('src')).sort())
        .toEqual(leads.map(({ data }) => data.cover).sort());
      if (covers.length) expect(covers[0]?.getAttribute('fetchpriority')).toBe('high');
      for (const img of covers.slice(1)) expect(img.getAttribute('loading')).toBe('lazy');
    }
    expect(home.querySelectorAll('.works-grid .work-card')).toHaveLength(works.length - homeLeads.length);
    expect(home.querySelector('.home-musings-box astro-island')?.getAttribute('client')).toBe('idle');
    expect(home.querySelector('.hero-eyebrow')).toBeNull();

    const filterScript = [...listing.querySelectorAll('script')]
      .find((script) => script.textContent.includes('[data-works-filter]'))?.textContent;
    expect(filterScript).toBeTruthy();
    new Function('document', 'window', filterScript!)(listing, window);
    const visible = () => [...listing.querySelectorAll('[data-work-item]:not([hidden]) .work-title a')]
      .map((link) => link.getAttribute('href')).sort();
    const expected = (filter: string) => works
      .filter(({ data }) => filter === 'all' || getWorkKind(data) === filter)
      .map(({ data }) => workPath(data.slug)).sort();
    expect(visible()).toEqual(expected('fde'));
    for (const filter of ['open-source', 'product', 'fde', 'all']) {
      listing.querySelector<HTMLButtonElement>(`button[data-filter="${filter}"]`)!.click();
      expect(visible()).toEqual(expected(filter));
    }
  });

  it('publishes exactly the source post URLs, titles, dates and summaries in both feeds', () => {
    const rss = readFileSync(join(DIST, 'rss.xml'), 'utf8');
    expect(readFileSync(join(DIST, 'feed.xml'), 'utf8')).toBe(rss);
    const items = [...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
      url: xmlText(item!, 'link')[0],
      title: xmlText(item!, 'title')[0],
      date: xmlText(item!, 'pubDate')[0],
      summary: xmlText(item!, 'description')[0],
    }));
    const expected = posts.map(({ data }) => ({
      url: new URL(postPath(data.slug), SITE).href,
      title: data.title,
      date: data.publishedAt.toUTCString(),
      summary: data.summary,
    }));
    expect(items.sort((a, b) => a.url!.localeCompare(b.url!)))
      .toEqual(expected.sort((a, b) => a.url.localeCompare(b.url)));
  });

  it('emits permanent legacy redirects and preserves tag aliases', () => {
    const rules = readFileSync(join(DIST, '_redirects'), 'utf8').trim().split(/\r?\n/);
    expect(rules).toEqual(expect.arrayContaining([
      '/index / 301',
      '/links /about 301',
      '/categories/geek /categories 301',
      '/tags/javascript /tags/JavaScript 301',
      '/tags/node脚本自启动 /tags/Node-脚本自启动 301',
    ]));
  });

  it('keeps taxonomy pages canonical and followable but excludes them from indexing', () => {
    for (const [section, terms] of Object.entries(taxonomy)) {
      for (const path of [`/${section}`, ...[...terms.keys()].map((slug) => `/${section}/${slug}`)]) {
        const page = readPage(path);
        expect(page.querySelector('meta[name="robots"]')?.getAttribute('content'), path).toBe('noindex, follow');
        expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href'), path).toBe(new URL(path, SITE).href);
      }
    }
  });

  it('lists exactly the indexable pages across the sitemap shards', () => {
    const index = readFileSync(join(DIST, 'sitemap-index.xml'), 'utf8');
    const shards = xmlText(index, 'loc');
    expect(shards.length).toBeGreaterThan(0);
    expect(new Set(shards).size).toBe(shards.length);
    const urls = shards.flatMap((shard) => {
      const url = new URL(shard);
      expect(url.href).toMatch(/^https:\/\/vincentko\.top\/sitemap-\d+\.xml$/);
      return xmlText(readFileSync(join(DIST, url.pathname), 'utf8'), 'loc');
    });
    const paths = [
      ...INDEXABLE_CORE,
      ...posts.map(({ data }) => postPath(data.slug)),
      ...works.map(({ data }) => workPath(data.slug)),
    ];
    expect(urls.sort()).toEqual(paths.map((path) => new URL(path, SITE).href).sort());
    for (const path of paths) {
      expect(readPage(path).querySelector('meta[name="robots"][content*="noindex"]'), path).toBeNull();
    }
  });

  it('indexes exactly the published content with current titles, metadata and body text', () => {
    const index: SearchEntry[] = JSON.parse(readFileSync(join(DIST, 'search-index.json'), 'utf8'));
    const expected = [
      ...posts.map(({ data, body }) => ({
        type: 'post', url: postPath(data.slug), title: data.title,
        date: formatIsoDate(data.publishedAt), tags: data.tags,
        content: markdownToPlainText(body) || undefined,
        summary: truncateText(data.summary ?? markdownToPlainText(body), SEARCH_SUMMARY_MAX_LENGTH),
      })),
      ...works.map(({ data, body }) => ({
        type: 'work', url: workPath(data.slug), title: data.title,
        date: formatIsoDate(data.publishedAt), tags: data.techStack,
        content: markdownToPlainText(body) || undefined,
        summary: truncateText(data.tagline, SEARCH_SUMMARY_MAX_LENGTH),
      })),
    ];
    expect(index.sort((a, b) => a.url.localeCompare(b.url)))
      .toEqual(expected.sort((a, b) => a.url.localeCompare(b.url)));
  });

  it('has zero broken internal links, unexpected relative links, or missing fragment anchors across all built HTML', () => {
    const htmlFiles = walkHtmlFiles(DIST);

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
        if (/^(?:https?:)?\/\//i.test(href)) {
          let parsed: URL;
          try {
            parsed = new URL(href, SITE);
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

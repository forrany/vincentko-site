# `vincentko.top`（闻｜言）新个人站点实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy Vincent Ko's bespoke personal site (`vincentko.top`, 「闻｜言」) showcasing personal products/works, long-form technical writing, and Blinko-powered musings on Astro 5 + Cloudflare Pages, while losslessly migrating all public Halo 2 posts from `GuangZhou-VPS`.

**Architecture:** Static-first Astro 5 site with Tailwind CSS v4 deployed to Cloudflare Pages (`output: 'static'` + `@astrojs/cloudflare`), where only `/api/musings` runs on demand to proxy and cache Blinko public notes in Cloudflare KV. Posts and Works live as typed Astro Content Collections in a public GitHub repository that also hosts Giscus Discussions; historical Halo 2 posts are exported read-only from a local copy of the PostgreSQL 15.4 data directory with exact `/archives/<slug>` and `/upload/*` preservation.

**Tech Stack:** Astro 5, Tailwind CSS v4, `@tailwindcss/typography`, `@astrojs/cloudflare`, `@astrojs/rss`, Preact/React lightweight islands, Vitest, Wrangler, Docker (`postgres:15.4` for local read-only Halo export), Turndown + DOMPurify/rehype-sanitize.

**Spec:** `/Users/vincentko/.orca/bots/bot/memory/2026-12-08-vincentko-site-design.md` (committed to `docs/superpowers/specs/2026-12-08-vincentko-site-design.md` in Task 1)

## Global Constraints

- Site is a personal builder home first (Hero + Featured Works centerpiece), not a blog-only template; Weaver is the wide lead featured card on `/`.
- Canonical article URL MUST remain `/archives/<slug>` verbatim; local Halo uploads MUST remain under `/upload/*`.
- Public GitHub repository hosts both code/content and Giscus Discussions: NEVER commit Halo `PRIVATE`/`INTERNAL`/deleted posts, unpublished sensitive drafts, or Blinko secrets.
- `GuangZhou-VPS:/root/halo2` is strictly read-only; export runs against a local copy of `/root/halo2/db` in an isolated temporary `postgres:15.4` container.
- Language is Chinese UI by default; posts support `lang: 'zh' | 'en'` (default `'zh'`).
- Blinko integration syncs all public notes (text JSON cached in Cloudflare KV, 300s soft TTL, 4s upstream timeout, stale-cache fallback on failure); Blinko downtime must NEVER block static HTML or break `/musings`.
- Keep existing Tencent Cloud COS URLs (`pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com`), add `referrerpolicy="no-referrer"` on external images, and fix known broken URLs (`undefinedtaishan.jpeg`).
- `比邻·Aside` card and detail page MUST stay strictly within the public boundary published on `github.com/forrany` README (no closed-source internal screenshots).
- DNS migration from DNSPod to Cloudflare MUST preserve all existing records (`ollama.vincentko.top -> cname.vercel-dns.com.`, Google verification TXT) and keep GitHub profile README RSS sync working (`feed.vincentko.top` 301 + `forrany/forrany` workflow update).

## Review Focus

- Blinko upstream times out (>4s) or returns 5xx while KV holds an older snapshot -> `/api/musings` must return HTTP 200 with `{ items, stale: true, status: 'fallback' }` within the timeout budget (pinned in Task 5).
- Halo 2 Postgres contains `PRIVATE`, `INTERNAL`, unpublished, or soft-deleted posts -> exporter must skip all of them so zero private content enters the public Git repo (pinned in Task 6).
- Halo 2 posts authored in rich-text HTML (`rawType: 'HTML'`) or containing malformed cover URLs (`undefinedtaishan.jpeg`) -> exporter must convert HTML safely into `.md` and audit must flag malformed `undefined` URLs (pinned in Task 6).
- Blinko public note Markdown contains raw `<script>` / event-handler HTML -> renderer must sanitize HTML before output so `/musings` cannot execute injected scripts (pinned in Task 5).
- Legacy URLs and RSS consumer (`forrany/forrany`) break after cutover -> every exported post slug must build into `dist/archives/<slug>/index.html` and both `/rss.xml` and `/feed.xml` must emit valid XML with `https://vincentko.top/archives/<slug>` links (pinned in Task 4 & Task 7).

---

## File Structure Map

```text
vincentko-site/
├── astro.config.mjs                 # Astro 5 + Cloudflare adapter + Tailwind v4 + Markdown/Shiki config
├── wrangler.jsonc                   # Cloudflare Pages config + MUSINGS_KV binding
├── package.json                     # pnpm scripts: dev, build, check, test, migrate:halo, audit:content
├── docs/superpowers/
│   ├── specs/2026-12-08-vincentko-site-design.md
│   └── plans/2026-12-08-vincentko-site-plan.md
├── public/
│   ├── upload/                      # Migrated 1.8 MB Halo local attachments (/upload/*)
│   └── works/weaver/                # Approved public Weaver screenshots copied from magic-tab
├── src/
│   ├── content.config.ts            # Astro 5 Content Collections schemas: posts, works
│   ├── content/
│   │   ├── posts/                   # Migrated & new Markdown/MDX posts
│   │   └── works/                   # weaver.md, bilin-aside.md, awesome-ollama-server.md, etc.
│   ├── styles/global.css            # Paper-light & graphite-dark tokens, CJK/Latin typography, prose
│   ├── lib/
│   │   ├── schemas.ts               # Shared Zod schemas & TypeScript interfaces (PostFrontmatter, WorkFrontmatter)
│   │   ├── content.ts               # Pure helpers: sortPosts, groupWorks, getRelatedPostsForWork, buildTimeline
│   │   ├── search.ts                # Pure builder for static ⌘K search index
│   │   ├── markdown.ts              # External image referrerpolicy rehype plugin + safe HTML sanitizer
│   │   └── blinko.ts                # Blinko API client, normalizer, KV soft-TTL cache & 4s fallback engine
│   ├── layouts/BaseLayout.astro     # HTML shell, FOUC-free theme init, OG/Twitter meta, Header & Footer
│   ├── components/
│   │   ├── Header.astro             # Single-line nav (首页/作品/文章/随想/归档/关于) + ⌘K + theme toggle
│   │   ├── Footer.astro             # Minimal footer (时间线, RSS, copyright)
│   │   ├── WorkCard.astro           # Featured wide lead card & standard work card
│   │   ├── PostListItem.astro       # Innei-style numbered minimalist post row
│   │   ├── SearchDialog.tsx         # Lightweight ⌘K search island
│   │   ├── MusingsStream.tsx        # Native musings renderer + pagination + stale notice
│   │   └── GiscusComments.astro     # Theme-synced lazy Giscus container
│   └── pages/
│       ├── index.astro              # Hero + Featured Works (centerpiece) + Recent 5 Posts + Recent Musings
│       ├── works/index.astro        # Grouped Works gallery (/works)
│       ├── works/[slug].astro       # Individual Work detail page + related posts (/works/<slug>)
│       ├── posts/index.astro        # All posts with tag/category filter
│       ├── archives/[slug].astro    # Canonical article page (/archives/<slug>) + TOC + Giscus
│       ├── timeline.astro           # Yearly/seasonal writing timeline
│       ├── tags/[tag].astro         # Tag archive
│       ├── categories/[category].astro # Category archive
│       ├── musings.astro            # Dedicated Blinko musings page
│       ├── about.astro              # Bio, skills, open-source & Colophon
│       ├── search-index.json.ts     # Build-time static JSON index for ⌘K
│       ├── rss.xml.ts               # RSS 2.0 feed (/rss.xml)
│       ├── feed.xml.ts              # RSS 2.0 alias (/feed.xml)
│       └── api/musings.ts           # On-demand Cloudflare Pages Function (prerender = false)
├── scripts/migrate-halo/
│   ├── parser.mjs                   # Pure Halo 2 JSON-to-Markdown/frontmatter transformer
│   ├── export-halo.mjs              # Connects to local temporary postgres:15.4 and writes posts
│   └── audit-migrated.mjs           # Post count, slug, /upload/*, and malformed URL verifier
└── tests/
    ├── content-schema.test.ts
    ├── search-index.test.ts
    ├── works-linking.test.ts
    ├── rss-and-routes.test.ts
    ├── blinko-musings.test.ts
    └── halo-migration.test.ts
```

---

### Task 1: Repository Bootstrap, Cloudflare Pages Config & Content Collection Schemas

**Files:**
- Create: `package.json`, `astro.config.mjs`, `tsconfig.json`, `wrangler.jsonc`, `.gitignore`
- Create: `docs/superpowers/specs/2026-12-08-vincentko-site-design.md`, `docs/superpowers/plans/2026-12-08-vincentko-site-plan.md`
- Create: `src/lib/schemas.ts`, `src/content.config.ts`
- Test: `tests/content-schema.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `postFrontmatterSchema` (`title: string`, `slug: string`, `publishedAt: Date`, `updatedAt?: Date`, `summary?: string`, `tags: string[]`, `category?: string`, `cover?: string`, `lang: 'zh' | 'en'` default `'zh'`, `draft: boolean` default `false`, `relatedWork?: string`)
  - `workFrontmatterSchema` (`title: string`, `slug: string`, `tagline: string`, `group: 'product-fde' | 'open-source'`, `statusBadge: string`, `featured: boolean`, `featuredOrder: number`, `cover?: string`, `links: Array<{ label: string; url: string; primary?: boolean }>`, `techStack: string[]`, `publishedAt: Date`)
  - `PostFrontmatter`, `WorkFrontmatter` TypeScript types

- [ ] **Step 1: Initialize Astro 5 workspace and copy spec/plan docs**
  Create the repository workspace with `pnpm`, install `astro`, `@astrojs/cloudflare`, `@astrojs/mdx`, `@astrojs/rss`, `@astrojs/sitemap`, `@astrojs/preact`, `preact`, `tailwindcss`, `@tailwindcss/vite`, `@tailwindcss/typography`, `vitest`, `zod`. Configure `.gitignore` to ignore `.env*`, `.wrangler/`, `dist/`, and `tmp-halo-export/`. Copy the approved spec and this plan into `docs/superpowers/`.

- [ ] **Step 2: Write failing schema tests in `tests/content-schema.test.ts`**
  ```ts
  import { describe, it, expect } from 'vitest';
  import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';

  describe('content schemas', () => {
    it('defaults post lang to zh and draft to false', () => {
      const parsed = postFrontmatterSchema.parse({
        title: 'Waffo 支付复盘',
        slug: 'waffo-payment-retro',
        publishedAt: '2026-12-08',
      });
      expect(parsed.lang).toBe('zh');
      expect(parsed.draft).toBe(false);
      expect(parsed.tags).toEqual([]);
    });

    it('rejects post slug containing slashes or whitespace', () => {
      expect(() =>
        postFrontmatterSchema.parse({
          title: 'Bad Slug',
          slug: 'archives/bad slug',
          publishedAt: '2026-12-08',
        })
      ).toThrow();
    });

    it('validates featured work card schema with group and links', () => {
      const parsed = workFrontmatterSchema.parse({
        title: 'Weaver',
        slug: 'weaver',
        tagline: 'Chrome 新标签页工作空间',
        group: 'product-fde',
        statusBadge: 'Chrome 扩展 · 已上架',
        featured: true,
        featuredOrder: 1,
        links: [{ label: '官网', url: 'https://weavertab.work', primary: true }],
        techStack: ['TypeScript', 'Chrome Extension', 'Supabase'],
        publishedAt: '2026-11-18',
      });
      expect(parsed.featuredOrder).toBe(1);
    });
  });
  ```

- [ ] **Step 3: Run test to verify failure**
  Run: `pnpm test tests/content-schema.test.ts`
  Expected: FAIL (module `../src/lib/schemas` not found)

- [ ] **Step 4: Implement `src/lib/schemas.ts`, `src/content.config.ts`, `astro.config.mjs`, and `wrangler.jsonc`**
  - `src/lib/schemas.ts`: export `postFrontmatterSchema`, `workFrontmatterSchema`, and inferred types; validate `slug` with `/^[a-zA-Z0-9._-]+$/`.
  - `src/content.config.ts`: define `posts` and `works` collections using Astro 5 `glob()` loaders referencing those schemas.
  - `astro.config.mjs`: set `site: 'https://vincentko.top'`, `output: 'static'`, `adapter: cloudflare()`, Tailwind v4 Vite plugin, MDX, Preact, Sitemap.
  - `wrangler.jsonc`: name `vincentko-site`, `pages_build_output_dir: "./dist"`, placeholder KV binding `MUSINGS_KV`.

- [ ] **Step 5: Run tests and Astro typecheck**
  Run: `pnpm test tests/content-schema.test.ts && pnpm astro check`
  Expected: PASS with 0 errors

- [ ] **Step 6: Commit**
  ```bash
  git add .
  git commit -m "chore: bootstrap Astro 5 Cloudflare Pages project and content schemas"
  ```

---

### Task 2: Paper/Graphite Design System, Layout Shell & `⌘K` Static Search

**Files:**
- Create: `src/styles/global.css`
- Create: `src/lib/search.ts`
- Create: `src/layouts/BaseLayout.astro`
- Create: `src/components/Header.astro`, `src/components/Footer.astro`, `src/components/SearchDialog.tsx`
- Create: `src/pages/search-index.json.ts`
- Test: `tests/search-index.test.ts`

**Interfaces:**
- Consumes: `PostFrontmatter`, `WorkFrontmatter` from `src/lib/schemas.ts`
- Produces:
  - `SearchEntry`: `{ type: 'post' | 'work'; title: string; url: string; summary: string; tags: string[]; date?: string }`
  - `buildSearchIndex(posts, works): SearchEntry[]`
  - `filterSearchEntries(entries: SearchEntry[], query: string): SearchEntry[]`
  - `BaseLayout.astro` props: `{ title: string; description?: string; lang?: 'zh' | 'en'; ogImage?: string; canonicalPath?: string }`

- [ ] **Step 1: Write failing tests in `tests/search-index.test.ts`**
  Assert `buildSearchIndex` includes published posts (with URL `/archives/<slug>`) and works (with URL `/works/<slug>`), excludes `draft: true` posts, and `filterSearchEntries` matches CJK and English substrings case-insensitively across title, summary, and tags.

- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/search-index.test.ts`
  Expected: FAIL

- [ ] **Step 3: Implement `src/lib/search.ts` and `src/pages/search-index.json.ts`**
  Keep search matching pure and zero-dependency (normalized lowercase substring + token scoring, title weighted above summary/tags).

- [ ] **Step 4: Implement design tokens (`src/styles/global.css`), `BaseLayout.astro`, `Header.astro`, `Footer.astro`, and `SearchDialog.tsx`**
  - Define light (warm paper `#faf9f6`, ink tiers, hairline borders, single restrained accent) and dark (graphite `#16171a`, matching contrast tiers) CSS variables; honor `prefers-reduced-motion`.
  - Inline FOUC-free theme initializer in `<head>`.
  - Single-line header: 「闻｜言」 brand mark, links `首页` / `作品` / `文章` / `随想` / `归档` / `关于`, `⌘K` button, light/dark toggle.
  - `SearchDialog.tsx` binds `Cmd/Ctrl+K` and `Escape`, lazy-fetches `/search-index.json` on first open.

- [ ] **Step 5: Run tests and typecheck**
  Run: `pnpm test tests/search-index.test.ts && pnpm astro check`
  Expected: PASS

- [ ] **Step 6: Commit**
  ```bash
  git add src/styles src/lib/search.ts src/layouts src/components src/pages/search-index.json.ts tests/search-index.test.ts
  git commit -m "feat: add paper/graphite design system, layout shell, and Cmd+K search"
  ```

---

### Task 3: First-Class Works Showcase & Homepage (`/`, `/works`, `/works/[slug]`)

**Files:**
- Create: `src/lib/content.ts`
- Create: `src/content/works/weaver.md`, `src/content/works/bilin-aside.md`, `src/content/works/awesome-ollama-server.md`, `src/content/works/taobao-auto-clicker.md`, `src/content/works/bk-aidev-agent.md`
- Create: `public/works/weaver/` (copy approved Weaver store/OG screenshot from `/Users/vincentko/Project/test-project/magic-tab/docs/brand/weaver/`)
- Create: `src/components/WorkCard.astro`, `src/components/PostListItem.astro`
- Create: `src/pages/index.astro`, `src/pages/works/index.astro`, `src/pages/works/[slug].astro`
- Test: `tests/works-linking.test.ts`

**Interfaces:**
- Consumes: `BaseLayout.astro`, `WorkFrontmatter`, `PostFrontmatter`
- Produces:
  - `getFeaturedWorks(works): WorkEntry[]` (sorted ascending by `featuredOrder`, Weaver first)
  - `groupWorks(works): { productFde: WorkEntry[]; openSource: WorkEntry[] }`
  - `getRelatedPostsForWork(posts, workSlug: string): PostEntry[]` (published only, newest first)
  - `getRecentPosts(posts, limit?: number): PostEntry[]`

- [ ] **Step 1: Write failing tests in `tests/works-linking.test.ts`**
  Assert:
  - `getFeaturedWorks` returns only `featured: true` items ordered by `featuredOrder` (Weaver index 0).
  - `groupWorks` splits `'product-fde'` and `'open-source'` accurately.
  - `getRelatedPostsForWork` returns only non-draft posts whose `relatedWork === 'weaver'`, newest first.

- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/works-linking.test.ts`
  Expected: FAIL

- [ ] **Step 3: Implement `src/lib/content.ts` and seed `src/content/works/*.md`**
  Populate real verified details from GitHub README & Weaver playbook:
  - `weaver.md`: `featuredOrder: 1`, `group: 'product-fde'`, cover `/works/weaver/cover.png`, links to `https://weavertab.work`, Chrome Web Store (`kplgjpmkepoonjoliohgeihakmaodlok`), and `https://youtu.be/mIKkNkEyK28`.
  - `bilin-aside.md`: `featuredOrder: 2`, `group: 'product-fde'`, strictly public FDE description matching `github.com/forrany` README (no internal screenshots).
  - `awesome-ollama-server.md`: `featuredOrder: 3`, `group: 'open-source'`, links to GitHub repo & `https://ollama.vincentko.top/`.
  - `taobao-auto-clicker.md` & `bk-aidev-agent.md`: `featured: false`, `group: 'open-source'`.

- [ ] **Step 4: Build `WorkCard.astro`, `PostListItem.astro`, `/works/index.astro`, `/works/[slug].astro`, and `/` (`index.astro`)**
  - Homepage layout order: Hero (identity + dual CTA 「查看作品」「阅读文章」 + social icons) -> **Featured Works centerpiece** (Weaver wide lead card with visual cover + 2 secondary cards) -> Recent 5 Writing (numbered Innei-style rows) -> Recent Musings placeholder wired in Task 5.
  - `/works/[slug].astro`: full work story, visual media, tech stack pills, external action buttons, and automatically aggregated "相关技术复盘与连载" section via `getRelatedPostsForWork`.

- [ ] **Step 5: Run tests and verify build**
  Run: `pnpm test tests/works-linking.test.ts && pnpm astro check`
  Expected: PASS

- [ ] **Step 6: Commit**
  ```bash
  git add src/lib/content.ts src/content/works public/works src/components/WorkCard.astro src/components/PostListItem.astro src/pages/index.astro src/pages/works tests/works-linking.test.ts
  git commit -m "feat: add first-class Works showcase, detail pages, and homepage"
  ```

---

### Task 4: Articles (`/archives/[slug]`), Archives, About, Giscus & RSS Feeds

**Files:**
- Create: `src/lib/markdown.ts`
- Create: `src/components/GiscusComments.astro`
- Create: `src/pages/archives/[slug].astro`
- Create: `src/pages/posts/index.astro`, `src/pages/timeline.astro`, `src/pages/tags/[tag].astro`, `src/pages/categories/[category].astro`, `src/pages/about.astro`
- Create: `src/pages/rss.xml.ts`, `src/pages/feed.xml.ts`
- Modify: `astro.config.mjs` (register `rehypeExternalImageNoReferrer`)
- Test: `tests/rss-and-routes.test.ts`

**Interfaces:**
- Consumes: `src/lib/content.ts`, `BaseLayout.astro`, `WorkCard.astro`, `PostListItem.astro`
- Produces:
  - `rehypeExternalImageNoReferrer()` rehype plugin adding `referrerpolicy="no-referrer"` and `loading="lazy"` to external `<img>` tags
  - `buildRssItems(posts, siteUrl)` returning canonical `https://vincentko.top/archives/<slug>` RSS items
  - `groupPostsByYearSeason(posts)` for `/timeline`

- [ ] **Step 1: Write failing tests in `tests/rss-and-routes.test.ts`**
  Assert:
  - `buildRssItems` generates links `https://vincentko.top/archives/<slug>`, excludes drafts, sorts newest first.
  - `rehypeExternalImageNoReferrer` adds `referrerpolicy: 'no-referrer'` to `https://pic-bed-1302552283.cos...` images while leaving `/upload/...` local images intact.
  - `groupPostsByYearSeason` groups posts into chronological years and seasons (`冬/春/夏/秋`).

- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/rss-and-routes.test.ts`
  Expected: FAIL

- [ ] **Step 3: Implement `src/lib/markdown.ts` and register rehype plugin in `astro.config.mjs`**

- [ ] **Step 4: Build `/archives/[slug].astro`, `GiscusComments.astro`, `/posts`, `/timeline`, `/tags/[tag]`, `/categories/[category]`, `/about`, `/rss.xml.ts`, and `/feed.xml.ts`**
  - `/archives/[slug].astro`: `~680px` reading column, sticky desktop TOC, code copy button script, native image lightbox dialog, related work card when `relatedWork` is set, prev/next post navigation, and `GiscusComments.astro` synced to theme change events (reading repo/category IDs from public config).
  - `/rss.xml.ts` and `/feed.xml.ts` share `buildRssItems` so both paths serve identical valid RSS 2.0 XML.

- [ ] **Step 5: Run tests and typecheck**
  Run: `pnpm test tests/rss-and-routes.test.ts && pnpm astro check`
  Expected: PASS

- [ ] **Step 6: Commit**
  ```bash
  git add src/lib/markdown.ts src/components/GiscusComments.astro src/pages/archives src/pages/posts src/pages/timeline.astro src/pages/tags src/pages/categories src/pages/about.astro src/pages/rss.xml.ts src/pages/feed.xml.ts astro.config.mjs tests/rss-and-routes.test.ts
  git commit -m "feat: add canonical /archives/[slug] posts, timeline, Giscus, and RSS feeds"
  ```

---

### Task 5: Blinko Musings Edge Proxy (`/api/musings`), KV Fallback & Native UI

**Files:**
- Create: `src/lib/blinko.ts`
- Create: `src/pages/api/musings.ts`
- Create: `src/components/MusingsStream.tsx`
- Create: `src/pages/musings.astro`
- Modify: `src/pages/index.astro` (mount Recent Musings preview using `MusingsStream` compact mode)
- Test: `tests/blinko-musings.test.ts`

**Interfaces:**
- Consumes: `MUSINGS_KV` binding & `BLINKO_BASE_URL` env from Cloudflare runtime
- Produces:
  - `MusingItem`: `{ id: string; content: string; contentHtml: string; createdAt: string; updatedAt?: string; tags: string[]; images: string[] }`
  - `MusingsResponse`: `{ items: MusingItem[]; fetchedAt: string | null; stale: boolean; status: 'fresh' | 'cached' | 'fallback' | 'unconfigured'; page: number; size: number; hasMore: boolean }`
  - `fetchMusingsWithCache(params: { page: number; size: number; baseUrl?: string; token?: string; kv?: KVLike; fetcher?: typeof fetch; now?: () => number }): Promise<MusingsResponse>`
  - `renderSafeMusingMarkdown(markdown: string): string`

- [ ] **Step 1: Write failing tests in `tests/blinko-musings.test.ts`**
  Cover all 5 required cases (including Review Focus items #1 and #4):
  1. Fresh KV cache hit (< 300s) returns `status: 'cached'`, `stale: false`, and never calls `fetcher`.
  2. Stale KV cache (>= 300s) calls `POST ${baseUrl}/api/v1/note/public-list`, normalizes items, writes back to KV, returns `status: 'fresh'`, `stale: false`.
  3. Upstream HTTP 500 or AbortError (> 4s timeout) falls back to stale KV snapshot returning `status: 'fallback'`, `stale: true` with existing items (never throws).
  4. Missing `baseUrl` returns `{ items: [], status: 'unconfigured', stale: false }`.
  5. `renderSafeMusingMarkdown('hi <script>alert(1)</script><img src=x onerror=alert(2)>')` strips `<script>` and `onerror` attributes while preserving normal Markdown links/code.

- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/blinko-musings.test.ts`
  Expected: FAIL

- [ ] **Step 3: Implement `src/lib/blinko.ts` and `src/pages/api/musings.ts`**
  - `export const prerender = false;` on `src/pages/api/musings.ts`.
  - Enforce 4000ms `AbortController` timeout on upstream Blinko `POST /api/v1/note/public-list`.
  - Use safe Markdown-to-HTML pipeline + HTML sanitization (`rehype-sanitize` or `sanitize-html`) so no raw scripts survive.
  - Strip all non-public/internal fields from Blinko payload.

- [ ] **Step 4: Build `MusingsStream.tsx`, `/musings.astro`, and connect Homepage recent musings block**
  - Client-hydrates from `/api/musings?page=1&size=5` on Homepage (compact mode) and `/api/musings?page=1&size=20` on `/musings` (paginated mode), keeping initial static HTML instant and decoupled from Blinko latency.
  - Displays subtle timestamp note when `stale === true`, never an error banner or blank screen.

- [ ] **Step 5: Run tests and typecheck**
  Run: `pnpm test tests/blinko-musings.test.ts && pnpm astro check`
  Expected: PASS

- [ ] **Step 6: Commit**
  ```bash
  git add src/lib/blinko.ts src/pages/api/musings.ts src/components/MusingsStream.tsx src/pages/musings.astro src/pages/index.astro tests/blinko-musings.test.ts
  git commit -m "feat: add Blinko musings edge proxy with KV fallback and native UI"
  ```

---

### Task 6: Halo 2 PostgreSQL 15.4 Read-Only Lossless Migration & Audit

**Files:**
- Create: `scripts/migrate-halo/parser.mjs`
- Create: `scripts/migrate-halo/export-halo.mjs`
- Create: `scripts/migrate-halo/audit-migrated.mjs`
- Create: `src/content/posts/*.md` (migrated public Halo posts)
- Create: `public/upload/*` (copied 1.8 MB local Halo attachments)
- Test: `tests/halo-migration.test.ts`

**Interfaces:**
- Consumes: `postFrontmatterSchema` from `src/lib/schemas.ts`, local read-only copy of `GuangZhou-VPS:/root/halo2/db` and `/root/halo2/halo2/attachments/upload/`
- Produces:
  - `parseHaloExportRows(rows): { exported: MigratedPost[]; skipped: Array<{ name: string; reason: string }> }`
  - `auditMigratedPosts(postsDir, uploadDir): { ok: boolean; errors: string[]; warnings: string[]; count: number }`

- [ ] **Step 1: Write failing tests in `tests/halo-migration.test.ts`**
  Cover Review Focus items #2 and #3:
  1. Skips `spec.visible === 'PRIVATE'`, `spec.visible === 'INTERNAL'`, `spec.publish !== true`, and `spec.deleted === true` with explicit skip reasons.
  2. Preserves exact `spec.slug`, UTF-8 Chinese titles/body, tags, categories, `publishTime`, and `cover` without octal escape corruption.
  3. Converts `rawType === 'HTML'` snapshot content cleanly via Turndown and marks output extension as `.md` (never `.mdx`).
  4. `auditMigratedPosts` flags malformed URLs containing `undefined` (such as `.../undefinedtaishan.jpeg`) and missing `/upload/...` files.

- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/halo-migration.test.ts`
  Expected: FAIL

- [ ] **Step 3: Implement `scripts/migrate-halo/parser.mjs`, `export-halo.mjs`, and `audit-migrated.mjs`**
  - `export-halo.mjs` queries Halo 2's `extensions` table via `pg` client against a local temporary Docker `postgres:15.4` container (read-only copy; never writes to `GuangZhou-VPS`).

- [ ] **Step 4: Run tests to verify parser and auditor pass**
  Run: `pnpm test tests/halo-migration.test.ts`
  Expected: PASS

- [ ] **Step 5: Execute real read-only Halo migration from `GuangZhou-VPS` copy and audit output**
  - Pull a read-only tarball of `GuangZhou-VPS:/root/halo2/db` and `/root/halo2/halo2/attachments/upload/` to a temporary directory outside the repo (`mktemp -d`), boot temporary `postgres:15.4`, run `export-halo.mjs`, copy `upload/*` to `public/upload/`, run `audit-migrated.mjs`, inspect and fix any flagged broken cover/image URLs (including `undefinedtaishan.jpeg`), then tear down and delete the temp DB copy.
  - Verify exported post count matches Postgres `PUBLISHED + PUBLIC` count and zero private posts were exported.

- [ ] **Step 6: Commit migrated public posts, attachments, and migration scripts**
  ```bash
  git add scripts/migrate-halo src/content/posts public/upload tests/halo-migration.test.ts
  git commit -m "feat: migrate public Halo 2 posts and local attachments losslessly"
  ```

---

### Task 7: Full Verification, Cloudflare Pages Deployment & DNS Cutover

**Files:**
- Create: `scripts/verify-build.mjs`
- Modify: `package.json` (add `verify:build` script)

**Interfaces:**
- Consumes: `dist/` build output, migrated `src/content/posts/`, `src/content/works/`
- Produces: Zero-broken-route verification report + live Cloudflare Pages preview & production cutover runbook

- [ ] **Step 1: Write `scripts/verify-build.mjs`**
  Assert against `dist/`:
  - Every published post's `dist/archives/<slug>/index.html` exists.
  - Every work's `dist/works/<slug>/index.html` exists.
  - `dist/rss.xml` and `dist/feed.xml` exist, are valid XML, and contain `https://vincentko.top/archives/` links.
  - `dist/search-index.json` parses cleanly and contains both `'work'` and `'post'` entries.
  - Every `/upload/*` link referenced in built HTML exists under `dist/upload/`.

- [ ] **Step 2: Run full automated validation suite**
  Run: `pnpm test && pnpm astro check && pnpm build && node scripts/verify-build.mjs`
  Expected: All tests pass, 0 TypeScript/Astro errors, build succeeds, `verify-build.mjs` exits 0 with exact post/work counts.

- [ ] **Step 3: Local real-browser visual & functional verification**
  Start `wrangler pages dev ./dist` and verify in browser (desktop 1280px + mobile 390px, Light & Dark):
  - Homepage hero, Weaver wide lead card, Aside & Awesome-Ollama-Server cards, Recent 5 Posts, Recent Musings.
  - `/works` and `/works/weaver` detail page.
  - Sample migrated `/archives/<slug>` pages (including CJK code blocks, COS images, local `/upload/*` images, TOC, copy button, Giscus container).
  - `/musings` fallback behavior when Blinko is unavailable, and `⌘K` search modal.

- [ ] **Step 4: Commit verification script**
  ```bash
  git add scripts/verify-build.mjs package.json
  git commit -m "chore: add build output and legacy route verification script"
  ```

- [ ] **Step 5: Provision GitHub public repo, Cloudflare Pages preview & user-approved DNS cutover (gated on owner sign-off for outward actions)**
  1. Create public GitHub repo `forrany/vincentko-site`, push `main`, enable GitHub Discussions and install Giscus App; wire real Giscus `repoId` / `categoryId`.
  2. Create Cloudflare Pages project `vincentko-site` + KV namespace `MUSINGS_KV`, configure `BLINKO_BASE_URL` secret, deploy and verify `*.pages.dev` preview.
  3. Export and verify all DNSPod records for `vincentko.top` (confirming `ollama.vincentko.top -> cname.vercel-dns.com.` and Google TXT are preserved), migrate NS to Cloudflare, bind `vincentko.top`, `www.vincentko.top` (301 -> apex), and `feed.vincentko.top` (301 -> `https://vincentko.top/rss.xml`).
  4. Update `forrany/forrany/.github/workflows/blog-post-workflow.yml` to pull `https://vincentko.top/rss.xml` and trigger a manual workflow run to verify GitHub Profile README updates cleanly.

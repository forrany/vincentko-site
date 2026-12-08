/**
 * Giscus (GitHub Discussions) comments. Pure configuration helpers shared by
 * `GiscusComments.astro` at build time and its client script.
 *
 * Configure with public build-time variables (Cloudflare Pages → Settings →
 * Environment variables):
 *
 *   PUBLIC_GISCUS_REPO         owner/name, default forrany/vincentko-site
 *   PUBLIC_GISCUS_REPO_ID      required, e.g. R_kgDO…
 *   PUBLIC_GISCUS_CATEGORY     default Announcements
 *   PUBLIC_GISCUS_CATEGORY_ID  required, e.g. DIC_kwDO…
 *
 * Until both IDs are set the article shows a short note instead of a Giscus
 * iframe that could only render an error.
 */

export const GISCUS_ORIGIN = 'https://giscus.app';
export const GISCUS_CLIENT_URL = `${GISCUS_ORIGIN}/client.js`;

export const GISCUS_DEFAULTS = {
  repo: 'forrany/vincentko-site',
  category: 'Announcements',
} as const;

export interface GiscusEnv {
  PUBLIC_GISCUS_REPO?: string;
  PUBLIC_GISCUS_REPO_ID?: string;
  PUBLIC_GISCUS_CATEGORY?: string;
  PUBLIC_GISCUS_CATEGORY_ID?: string;
}

export interface GiscusConfig {
  repo: string;
  repoId: string;
  category: string;
  categoryId: string;
}

export type GiscusSetup =
  | { enabled: true; config: GiscusConfig }
  | {
      enabled: false;
      repo: string;
      category: string;
      /** Variables that are unset or invalid. */
      missing: (keyof GiscusEnv)[];
    };

const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function resolveGiscusSetup(env: GiscusEnv): GiscusSetup {
  const repo = clean(env.PUBLIC_GISCUS_REPO) || GISCUS_DEFAULTS.repo;
  const category = clean(env.PUBLIC_GISCUS_CATEGORY) || GISCUS_DEFAULTS.category;
  const repoId = clean(env.PUBLIC_GISCUS_REPO_ID);
  const categoryId = clean(env.PUBLIC_GISCUS_CATEGORY_ID);

  const missing: (keyof GiscusEnv)[] = [];
  if (!REPO_PATTERN.test(repo)) missing.push('PUBLIC_GISCUS_REPO');
  if (!repoId) missing.push('PUBLIC_GISCUS_REPO_ID');
  if (!categoryId) missing.push('PUBLIC_GISCUS_CATEGORY_ID');

  if (missing.length > 0) return { enabled: false, repo, category, missing };
  return { enabled: true, config: { repo, repoId, category, categoryId } };
}

export type GiscusTheme = 'light' | 'dark_dimmed';

/**
 * Site theme → Giscus theme. Graphite (#16171a) sits closest to GitHub's
 * dimmed palette; pure `dark` would read as a black hole on the page.
 */
export function giscusThemeFor(theme: unknown): GiscusTheme {
  return theme === 'dark' ? 'dark_dimmed' : 'light';
}

export interface GiscusPageOptions {
  /** Stable discussion key, independent of URL encoding: `archives/<slug>`. */
  term: string;
  theme: GiscusTheme;
  lang?: 'zh' | 'en';
}

/** `data-*` attributes for the Giscus client script. */
export function giscusScriptAttributes(config: GiscusConfig, { term, theme, lang = 'zh' }: GiscusPageOptions) {
  return {
    'data-repo': config.repo,
    'data-repo-id': config.repoId,
    'data-category': config.category,
    'data-category-id': config.categoryId,
    // A specific term keeps one thread per post even for percent-encoded Chinese slugs.
    'data-mapping': 'specific',
    'data-term': term,
    'data-strict': '1',
    'data-reactions-enabled': '1',
    'data-emit-metadata': '0',
    'data-input-position': 'top',
    'data-theme': theme,
    'data-lang': lang === 'en' ? 'en' : 'zh-CN',
    'data-loading': 'lazy',
  } as const;
}

/** The `postMessage` payload that re-themes a mounted Giscus iframe. */
export function giscusThemeMessage(theme: GiscusTheme) {
  return { giscus: { setConfig: { theme } } };
}

export interface GiscusThemeSyncOptions {
  /** Theme stamped onto the Giscus `<script data-theme>` when injected. */
  initialTheme: GiscusTheme;
  /** Reads the site's current Giscus theme. */
  getTheme: () => GiscusTheme;
  /** Sends a theme update to the iframe; returns `false` if the iframe is not ready to receive. */
  postTheme: (theme: GiscusTheme) => boolean;
}

export interface GiscusThemeSync {
  onThemeChange(): void;
  onIframeLoad(): void;
  onWindowMessage(origin: string): void;
}

/**
 * Coordinates async theme updates for a booting Giscus iframe so a toggle made
 * while the iframe is still loading is never dropped, while guarding against
 * redundant message loops once converged.
 */
export function createGiscusThemeSync({
  initialTheme,
  getTheme,
  postTheme,
}: GiscusThemeSyncOptions): GiscusThemeSync {
  let lastSentTheme: GiscusTheme | null = initialTheme;
  let ready = false;

  return {
    onThemeChange() {
      const target = getTheme();
      if (ready && target === lastSentTheme) return;
      const sent = postTheme(target);
      if (ready && sent) lastSentTheme = target;
    },
    onIframeLoad() {
      // A frame load (including Giscus sign-in/sign-out reloads) resets iframe state.
      ready = false;
      lastSentTheme = null;
      postTheme(getTheme());
    },
    onWindowMessage(origin: string) {
      if (origin !== GISCUS_ORIGIN) return;
      ready = true;
      const target = getTheme();
      if (target === lastSentTheme) return;
      if (postTheme(target)) lastSentTheme = target;
    },
  };
}

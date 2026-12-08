/**
 * Browser globals shared by the inline theme script (BaseLayout), Header and the
 * SearchDialog island. Listening for `theme-change` is the supported way for
 * other islands (e.g. Giscus) to follow the theme:
 *
 *   window.addEventListener('theme-change', (event) => event.detail.theme);
 */

type SiteTheme = 'light' | 'dark';

interface SiteThemeController {
  /** The theme currently applied to `<html>`. */
  get(): SiteTheme;
  /** Applies and persists a theme, then dispatches `theme-change`. */
  set(theme: SiteTheme): void;
  toggle(): void;
}

interface SiteThemeChangeDetail {
  theme: SiteTheme;
  /** `user` for the toggle button, `system` when the OS preference changes. */
  source: 'user' | 'system';
}

interface Window {
  __theme?: SiteThemeController;
  /** Set once the SearchDialog island has hydrated. */
  __searchReady?: boolean;
  /** Set when search was requested before hydration; the island opens on mount. */
  __searchQueued?: boolean;
}

interface WindowEventMap {
  'theme-change': CustomEvent<SiteThemeChangeDetail>;
  'open-search': CustomEvent<void>;
}

/** Public build-time variables for Giscus comments (see src/lib/giscus.ts). */
interface ImportMetaEnv {
  readonly PUBLIC_GISCUS_REPO?: string;
  readonly PUBLIC_GISCUS_REPO_ID?: string;
  readonly PUBLIC_GISCUS_CATEGORY?: string;
  readonly PUBLIC_GISCUS_CATEGORY_ID?: string;
}

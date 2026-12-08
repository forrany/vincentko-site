import { describe, expect, it } from 'vitest';
import {
  GISCUS_DEFAULTS,
  GISCUS_ORIGIN,
  createGiscusThemeSync,
  giscusScriptAttributes,
  giscusThemeFor,
  giscusThemeMessage,
  resolveGiscusSetup,
  type GiscusTheme,
} from '../src/lib/giscus';

const repoId = 'R_kgDOTest';
const categoryId = 'DIC_kwDOTest';

describe('resolveGiscusSetup', () => {
  it('stays disabled until both IDs are configured, keeping the repo and category defaults', () => {
    expect(resolveGiscusSetup({})).toEqual({
      enabled: false,
      repo: 'forrany/vincentko-site',
      category: 'Announcements',
      missing: ['PUBLIC_GISCUS_REPO_ID', 'PUBLIC_GISCUS_CATEGORY_ID'],
    });
    expect(resolveGiscusSetup({ PUBLIC_GISCUS_REPO_ID: repoId })).toMatchObject({
      enabled: false,
      missing: ['PUBLIC_GISCUS_CATEGORY_ID'],
    });
    expect(resolveGiscusSetup({ PUBLIC_GISCUS_REPO_ID: '  ', PUBLIC_GISCUS_CATEGORY_ID: categoryId })).toMatchObject({
      enabled: false,
      missing: ['PUBLIC_GISCUS_REPO_ID'],
    });
  });

  it('enables comments with defaults when only the IDs are set', () => {
    expect(resolveGiscusSetup({ PUBLIC_GISCUS_REPO_ID: repoId, PUBLIC_GISCUS_CATEGORY_ID: categoryId })).toEqual({
      enabled: true,
      config: { repo: GISCUS_DEFAULTS.repo, repoId, category: GISCUS_DEFAULTS.category, categoryId },
    });
  });

  it('uses trimmed overrides and rejects a malformed repo', () => {
    expect(
      resolveGiscusSetup({
        PUBLIC_GISCUS_REPO: ' someone/comments ',
        PUBLIC_GISCUS_CATEGORY: ' General ',
        PUBLIC_GISCUS_REPO_ID: repoId,
        PUBLIC_GISCUS_CATEGORY_ID: categoryId,
      })
    ).toEqual({ enabled: true, config: { repo: 'someone/comments', repoId, category: 'General', categoryId } });

    expect(
      resolveGiscusSetup({ PUBLIC_GISCUS_REPO: 'https://github.com/x/y', PUBLIC_GISCUS_REPO_ID: repoId, PUBLIC_GISCUS_CATEGORY_ID: categoryId })
    ).toMatchObject({ enabled: false, missing: ['PUBLIC_GISCUS_REPO'] });
  });
});

describe('giscus theme', () => {
  it.each([
    ['light', 'light'],
    ['dark', 'dark_dimmed'],
    [undefined, 'light'],
    ['sepia', 'light'],
  ])('maps the site theme %s to %s', (theme, expected) => {
    expect(giscusThemeFor(theme)).toBe(expected);
  });

  it('builds the setConfig message the iframe listens for', () => {
    expect(giscusThemeMessage('dark_dimmed')).toEqual({ giscus: { setConfig: { theme: 'dark_dimmed' } } });
  });
});

describe('giscusScriptAttributes', () => {
  const config = { repo: 'forrany/vincentko-site', repoId, category: 'Announcements', categoryId };

  it('maps one thread per post through a stable specific term', () => {
    const attributes = giscusScriptAttributes(config, {
      term: 'archives/一篇帮你彻底弄懂nodejs中的buffer',
      theme: 'light',
    });
    expect(attributes).toMatchObject({
      'data-repo': 'forrany/vincentko-site',
      'data-repo-id': repoId,
      'data-category': 'Announcements',
      'data-category-id': categoryId,
      'data-mapping': 'specific',
      'data-term': 'archives/一篇帮你彻底弄懂nodejs中的buffer',
      'data-strict': '1',
      'data-theme': 'light',
      'data-lang': 'zh-CN',
      'data-loading': 'lazy',
    });
  });

  it('follows the post language and theme', () => {
    expect(giscusScriptAttributes(config, { term: 'archives/x', theme: 'dark_dimmed', lang: 'en' })).toMatchObject({
      'data-theme': 'dark_dimmed',
      'data-lang': 'en',
    });
  });
});

describe('createGiscusThemeSync', () => {
  it('converges to a theme toggled before the iframe mounts and ignores redundant giscus messages', () => {
    let siteTheme: GiscusTheme = 'light';
    let mounted = false;
    const posted: GiscusTheme[] = [];

    const sync = createGiscusThemeSync({
      initialTheme: 'light',
      getTheme: () => siteTheme,
      postTheme: (theme) => {
        if (!mounted) return false;
        posted.push(theme);
        return true;
      },
    });

    // User switches to dark while iframe has not even mounted yet.
    siteTheme = 'dark_dimmed';
    sync.onThemeChange();
    expect(posted).toEqual([]);

    // Non-giscus messages are ignored.
    sync.onWindowMessage('https://example.com');
    expect(posted).toEqual([]);

    // Iframe finishes loading and posts its first giscus message.
    mounted = true;
    sync.onIframeLoad();
    expect(posted).toEqual(['dark_dimmed']);

    sync.onWindowMessage(GISCUS_ORIGIN);
    expect(posted).toEqual(['dark_dimmed', 'dark_dimmed']);

    // Further giscus resize messages must not trigger a postMessage loop.
    sync.onWindowMessage(GISCUS_ORIGIN);
    sync.onWindowMessage(GISCUS_ORIGIN);
    expect(posted).toEqual(['dark_dimmed', 'dark_dimmed']);

    // Later toggles post once per actual change.
    siteTheme = 'light';
    sync.onThemeChange();
    sync.onThemeChange();
    expect(posted).toEqual(['dark_dimmed', 'dark_dimmed', 'light']);
  });

  it('resyncs the current theme after a second iframe load (e.g. Giscus sign-in/sign-out reload)', () => {
    let siteTheme: GiscusTheme = 'light';
    const posted: GiscusTheme[] = [];

    const sync = createGiscusThemeSync({
      initialTheme: 'light',
      getTheme: () => siteTheme,
      postTheme: (theme) => {
        posted.push(theme);
        return true;
      },
    });

    // Initial load and boot settle in dark_dimmed.
    sync.onIframeLoad();
    sync.onWindowMessage(GISCUS_ORIGIN);
    siteTheme = 'dark_dimmed';
    sync.onThemeChange();
    sync.onWindowMessage(GISCUS_ORIGIN);
    expect(posted).toEqual(['light', 'light', 'dark_dimmed']);

    // Iframe reloads (e.g., after GitHub OAuth sign-in/sign-out): must resync dark_dimmed,
    // then settle without looping on subsequent giscus messages.
    sync.onIframeLoad();
    sync.onWindowMessage(GISCUS_ORIGIN);
    sync.onWindowMessage(GISCUS_ORIGIN);
    expect(posted).toEqual(['light', 'light', 'dark_dimmed', 'dark_dimmed', 'dark_dimmed']);
  });

  it('does not spam messages on repeated giscus notifications when theme matches initialTheme', () => {
    const posted: GiscusTheme[] = [];
    const sync = createGiscusThemeSync({
      initialTheme: 'dark_dimmed',
      getTheme: () => 'dark_dimmed',
      postTheme: (theme) => {
        posted.push(theme);
        return true;
      },
    });

    sync.onWindowMessage(GISCUS_ORIGIN);
    sync.onWindowMessage(GISCUS_ORIGIN);
    expect(posted).toEqual([]);
  });
});

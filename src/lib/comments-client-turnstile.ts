interface TurnstileAPI {
  render(element: HTMLElement, options: {
    sitekey: string;
    action: string;
    appearance: 'interaction-only';
    execution: 'execute';
    size: 'flexible';
    theme: 'light' | 'dark' | 'auto';
    'response-field': false;
    callback: (token: string) => void;
    'error-callback': () => void;
    'expired-callback': () => void;
    'timeout-callback': () => void;
    'before-interactive-callback': () => void;
  }): string;
  reset(id: string): void;
  execute(id: string): void;
  remove(id: string): void;
}

type TurnstileWindow = Window & { turnstile?: TurnstileAPI };
let loading: Promise<TurnstileAPI> | undefined;

function loadScriptOnce() {
  const browser = window as TurnstileWindow;
  if (browser.turnstile) return Promise.resolve(browser.turnstile);

  return new Promise<TurnstileAPI>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('Turnstile script unavailable'));
    };
    const timeout = window.setTimeout(fail, 15_000);
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.addEventListener('error', fail, { once: true });
    script.addEventListener('load', () => {
      if (!browser.turnstile) return fail();
      clearTimeout(timeout);
      resolve(browser.turnstile);
    }, { once: true });
    document.head.append(script);
  });
}

function loadScript() {
  loading ??= loadScriptOnce().catch(() => loadScriptOnce()).catch((error) => {
    loading = undefined;
    throw error;
  });

  return loading;
}

export function createCommentChallenge(
  element: HTMLElement,
  sitekey: string,
  expire: () => void,
  setLoading: (loading: boolean) => void,
) {
  let widget: Promise<{ api: TurnstileAPI; id: string }> | undefined;
  let pending: { success: (token: string) => void; fail: () => void; allowInteraction: () => void } | undefined;

  const fail = () => {
    expire();
    pending?.fail();
  };

  function prepare() {
    if (!sitekey) return Promise.reject(new Error('Missing Turnstile site key'));
    if (widget) return widget;
    setLoading(true);
    widget = loadScript().then((api) => {
      const id = api.render(element, {
        sitekey,
        action: 'comment_submit',
        appearance: 'interaction-only',
        execution: 'execute',
        size: 'flexible',
        theme: window.__theme?.get() ?? 'auto',
        'response-field': false,
        callback: (token) => pending?.success(token),
        'error-callback': fail,
        'expired-callback': fail,
        'timeout-callback': fail,
        'before-interactive-callback': () => pending?.allowInteraction(),
      });
      return { api, id };
    }).catch((error) => {
      widget = undefined;
      throw error;
    }).finally(() => setLoading(false));
    return widget;
  }

  async function execute() {
    const { api, id } = await prepare();
    setLoading(true);
    return new Promise<string>((resolve, reject) => {
      let timeout = window.setTimeout(fail, 15_000);
      pending = {
        success(token) {
          clearTimeout(timeout);
          pending = undefined;
          resolve(token);
        },
        fail() {
          clearTimeout(timeout);
          pending = undefined;
          api.reset(id);
          reject(new Error('Turnstile challenge failed'));
        },
        allowInteraction() {
          setLoading(false);
          clearTimeout(timeout);
          timeout = window.setTimeout(fail, 270_000);
        },
      };
      try {
        api.execute(id);
      } catch {
        fail();
      }
    }).finally(() => setLoading(false));
  }

  return {
    prepare,
    execute,
    async reset() {
      const ready = await widget?.catch(() => undefined);
      ready?.api.reset(ready.id);
    },
    async remove() {
      const ready = widget;
      widget = undefined;
      const rendered = await ready?.catch(() => undefined);
      rendered?.api.remove(rendered.id);
    },
  };
}

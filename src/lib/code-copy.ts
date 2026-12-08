/**
 * Copy buttons for code blocks. Progressive enhancement: without JavaScript the
 * blocks stay plain `<pre>`s. Each block gets a wrapper so the button stays put
 * while the code scrolls sideways.
 */

const RESET_AFTER_MS = 2000;

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Insecure context or denied permission: fall back to a hidden selection.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  document.body.append(area);
  area.select();
  let copied = false;
  try {
    // Legacy fallback for browsers without the async Clipboard API (deprecated, still supported).
    const legacy = document as unknown as { execCommand(command: string): boolean };
    copied = legacy.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

/**
 * @param root      element whose `<pre>` blocks get a copy button
 * @param announcer optional live region that reads the result out
 */
export function enhanceCodeBlocks(root: ParentNode, announcer?: HTMLElement | null): void {
  for (const pre of Array.from(root.querySelectorAll<HTMLPreElement>('pre'))) {
    if (pre.parentElement?.classList.contains('code-block')) continue;

    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    pre.replaceWith(wrapper);
    wrapper.append(pre);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy';
    button.textContent = '复制';
    button.setAttribute('aria-label', '复制代码');
    wrapper.append(button);

    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      const code = pre.querySelector('code') ?? pre;
      const copied = await writeClipboard((code.textContent ?? '').replace(/\n$/, ''));
      button.textContent = copied ? '已复制' : '复制失败';
      button.dataset.state = copied ? 'copied' : 'failed';
      if (announcer) announcer.textContent = copied ? '代码已复制到剪贴板' : '没能复制，请手动选择代码';
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.textContent = '复制';
        delete button.dataset.state;
        if (announcer) announcer.textContent = '';
      }, RESET_AFTER_MS);
    });
  }
}

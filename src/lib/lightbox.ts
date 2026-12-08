/**
 * Click-to-zoom image viewer shared by article bodies and the musings stream.
 *
 * One native `<dialog>` is created on first use: it traps focus, puts the page
 * behind it out of reach, and closes on Escape. A click anywhere (image or
 * backdrop) or the close button also closes it, and focus returns to the image
 * that opened it. External images keep `referrerpolicy="no-referrer"` so
 * hotlink-protected hosts (Tencent COS) serve them from any domain.
 */
import '../styles/lightbox.css';
import { setScrollLock } from './scroll-lock';

interface LightboxElements {
  dialog: HTMLDialogElement;
  image: HTMLImageElement;
  caption: HTMLElement;
  close: HTMLButtonElement;
}

let elements: LightboxElements | undefined;
let returnFocus: HTMLElement | null = null;

const CLOSE_ICON =
  '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

function ensureLightbox(): LightboxElements {
  if (elements) return elements;

  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', '图片预览');

  const figure = document.createElement('figure');
  figure.className = 'lightbox-figure';
  const image = document.createElement('img');
  image.className = 'lightbox-image';
  image.alt = '';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  const caption = document.createElement('figcaption');
  caption.className = 'lightbox-caption';
  caption.hidden = true;
  figure.append(image, caption);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'lightbox-close';
  close.setAttribute('aria-label', '关闭图片预览');
  close.innerHTML = CLOSE_ICON;

  dialog.append(figure, close);
  document.body.append(dialog);

  dialog.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    setScrollLock('lightbox', false);
    image.removeAttribute('src');
    const target = returnFocus;
    returnFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  });

  elements = { dialog, image, caption, close };
  return elements;
}

export interface LightboxImage {
  src: string;
  alt?: string;
  /** Receives focus again when the viewer closes. */
  trigger?: HTMLElement | null;
}

export function openLightbox({ src, alt = '', trigger }: LightboxImage): void {
  const { dialog, image, caption, close } = ensureLightbox();
  if (dialog.open) return;

  returnFocus = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  // Set the policy before the source, so the first request already omits the referrer.
  image.referrerPolicy = 'no-referrer';
  image.alt = alt;
  image.src = src;
  caption.textContent = alt;
  caption.hidden = !alt.trim();

  dialog.showModal();
  setScrollLock('lightbox', true);
  close.focus({ preventScroll: true });
}

/**
 * Wraps each image under `root` in a zoom button. Images that already sit in a
 * link or button keep that behaviour; `[data-no-zoom]` opts an image out.
 */
export function enhanceZoomableImages(root: ParentNode, selector = 'img'): void {
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>(selector))) {
    if (img.closest('a, button, [data-no-zoom]')) continue;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zoomable';
    const label = img.alt.trim();
    button.setAttribute('aria-label', label ? `放大图片：${label}` : '放大图片');
    img.replaceWith(button);
    button.append(img);

    button.addEventListener('click', () => {
      openLightbox({ src: img.currentSrc || img.src, alt: img.alt, trigger: button });
    });
  }
}

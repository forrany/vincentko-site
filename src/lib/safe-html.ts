/**
 * Browser-side allowlist sanitizer for musing HTML. `/api/musings` already
 * renders notes through rehype-sanitize; this second pass means a stale cache
 * entry or a future server bug still cannot put markup with behaviour into the
 * page. Parsing happens in an inert `<template>`, so nothing runs or loads
 * while the tree is cleaned.
 */
import { INLINE_TAG_CLASS, isInlineTag } from './musing-inline-tag';

/** Allowed elements and their allowed attributes (mirrors the server allowlist). */
const ALLOWED: Record<string, readonly string[]> = {
  P: [],
  BR: [],
  H1: [],
  H2: [],
  H3: [],
  H4: [],
  H5: [],
  H6: [],
  HR: [],
  STRONG: [],
  EM: [],
  DEL: [],
  CODE: [],
  PRE: [],
  BLOCKQUOTE: [],
  UL: [],
  OL: ['start'],
  LI: [],
  A: ['href', 'title'],
};

/** Harmless wrappers whose text is kept when the element itself is not allowed. */
const UNWRAP = new Set(['SPAN', 'DIV', 'SECTION', 'B', 'I', 'U', 'S', 'SMALL', 'SUB', 'SUP', 'MARK']);

const SAFE_HREF = /^(?:https?:|mailto:)/i;

function clean(parent: ParentNode): void {
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.remove();
      continue;
    }

    const element = node as Element;
    const allowed = element.tagName === 'SPAN'
      ? element.getAttribute('class') === INLINE_TAG_CLASS && isInlineTag(element.getAttribute('data-tag') ?? '')
        ? ['class', 'data-tag']
        : undefined
      : ALLOWED[element.tagName];
    if (!allowed) {
      if (UNWRAP.has(element.tagName)) {
        clean(element);
        element.replaceWith(...Array.from(element.childNodes));
      } else {
        element.remove();
      }
      continue;
    }

    for (const { name } of Array.from(element.attributes)) {
      if (!allowed.includes(name)) element.removeAttribute(name);
    }
    if (element.tagName === 'A') {
      const href = element.getAttribute('href')?.trim() ?? '';
      if (!SAFE_HREF.test(href)) element.removeAttribute('href');
      element.setAttribute('rel', 'noopener noreferrer');
    }
    clean(element);
    if (element.tagName === 'P' && !element.children.length && !element.textContent?.trim()) element.remove();
  }
}

/** Browser only. Without a DOM there is no safe parser, so it fails closed. */
export function sanitizeHtml(html: string): string {
  if (typeof document === 'undefined') return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  clean(template.content);
  return template.innerHTML;
}

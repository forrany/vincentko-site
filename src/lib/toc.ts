/**
 * Table of contents for long-form pages, built from the headings Astro's
 * `render()` returns. Pure; the scroll-spy lives in `TableOfContents.astro`.
 */

export interface MarkdownHeadingLike {
  depth: number;
  slug: string;
  text: string;
}

export interface TocItem {
  slug: string;
  text: string;
  /** 0 for the top level shown, 1 for nested entries. */
  level: 0 | 1;
}

export interface TocOptions {
  /** Fewer entries than this and the page renders no TOC (default 2). */
  minItems?: number;
}

/**
 * `<h2>` and `<h3>` entries. When a post has no `<h2>` its `<h3>`s become the
 * top level, so the list never starts indented.
 */
export function buildToc(headings: readonly MarkdownHeadingLike[], { minItems = 2 }: TocOptions = {}): TocItem[] {
  const entries = headings
    .filter((heading) => (heading.depth === 2 || heading.depth === 3) && heading.slug && heading.text.trim())
    .map((heading) => ({ ...heading, text: heading.text.replace(/\s+/g, ' ').trim() }));
  if (entries.length < minItems) return [];

  const top = Math.min(...entries.map((heading) => heading.depth));
  return entries.map(({ depth, slug, text }) => ({ slug, text, level: depth > top ? 1 : 0 }));
}

export interface TocNode extends TocItem {
  children: TocItem[];
}

/**
 * Nests level-1 entries under the preceding top-level entry for a semantic
 * `<ol>` tree. A level-1 entry with no parent yet (an h3 before the first h2)
 * stays at the top level.
 */
export function nestToc(items: readonly TocItem[]): TocNode[] {
  const nodes: TocNode[] = [];
  for (const item of items) {
    const parent = nodes.at(-1);
    if (item.level === 1 && parent) parent.children.push(item);
    else nodes.push({ ...item, children: [] });
  }
  return nodes;
}

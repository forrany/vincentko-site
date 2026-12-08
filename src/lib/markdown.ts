import type { Nodes, Root } from 'hast';
import rehypeRaw from 'rehype-raw';
import type { Transformer } from 'unified';

export function isExternalUrl(src: string): boolean {
  const value = src.trim();
  return /^https?:\/\//i.test(value) && URL.canParse(value);
}

function hasRawHtml(node: Nodes): boolean {
  return node.type === 'raw' || ('children' in node && node.children.some(hasRawHtml));
}

function applyImagePolicy(node: Nodes): void {
  if (node.type === 'element' && node.tagName === 'img') {
    const { src } = node.properties;
    if (typeof src === 'string' && isExternalUrl(src)) {
      node.properties.referrerPolicy = 'no-referrer';
      node.properties.loading = 'lazy';
    }
  }
  if ('children' in node) node.children.forEach(applyImagePolicy);
}

export function rehypeExternalImageNoReferrer(): Transformer<Root, Root> {
  const parseRaw = rehypeRaw();
  return (tree, file) => {
    // For Markdown, Astro's raw HTML pass normally runs after user plugins.
    // Parse early only when necessary. MDX runs its own JSX-aware raw pass first.
    const root = hasRawHtml(tree) ? parseRaw(tree, file) : tree;
    applyImagePolicy(root);
    return root;
  };
}

function demoteH1(node: Nodes): void {
  if (node.type === 'element' && node.tagName === 'h1') node.tagName = 'h2';
  if ('children' in node) node.children.forEach(demoteH1);
}

/**
 * The page template owns the only `<h1>`: the post or work title. Body headings
 * written as `# …`, common in posts migrated from Halo, become `<h2>`, so the
 * document outline and the table of contents start one level below the title.
 * Register after `rehypeExternalImageNoReferrer`, which parses raw HTML first.
 */
export function rehypeDemoteH1(): Transformer<Root, Root> {
  return (tree) => {
    demoteH1(tree);
  };
}

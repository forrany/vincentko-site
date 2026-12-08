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

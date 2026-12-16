import type { Nodes, Root } from 'hast';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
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

export function rehypeSafeMarkdown({ preview = false } = {}): Transformer<Root, Root> {
  const sanitize = rehypeSanitize({
    ...defaultSchema,
    attributes: {
      ...defaultSchema.attributes,
      img: [...(defaultSchema.attributes?.img ?? []), 'width', 'height', 'loading', 'referrerPolicy'],
      pre: ['className', 'style', 'tabIndex'],
      span: ['className', 'style'],
    },
    strip: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'template'],
  });
  return (tree) => {
    const filterStyles = (node: Nodes) => {
      if (node.type === 'element' && typeof node.properties.style === 'string') {
        const color = /^(?:color|background-color|--shiki-(?:light|dark)(?:-bg)?):\s*#[a-f0-9]{3,8}$/i;
        const font = /^font-(?:style:\s*italic|weight:\s*(?:bold|[1-9]00))$/i;
        const style = node.properties.style.split(';').map((item) => item.trim())
          .filter((item) => color.test(item) || font.test(item)).join(';');
        if (style) node.properties.style = style;
        else delete node.properties.style;
      }
      if ('children' in node) node.children.forEach(filterStyles);
    };
    filterStyles(tree);
    const root = sanitize(tree);
    const applyPolicy = (node: Nodes) => {
      if (node.type === 'element') {
        const { id } = node.properties;
        if (typeof id === 'string' && /^user-content-user-content-fn(?:ref)?-[\w-]+$/.test(id)) {
          node.properties.id = id.slice('user-content-'.length);
        }
        if (preview) {
          delete node.properties.src;
          delete node.properties.srcSet;
          delete node.properties.href;
        }
      }
      if ('children' in node) node.children.forEach(applyPolicy);
    };
    applyPolicy(root);
    return root;
  };
}

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { rehypeDemoteH1, rehypeExternalImageNoReferrer, rehypeSafeMarkdown } from '../markdown';

const renderer = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeExternalImageNoReferrer)
  .use(rehypeSafeMarkdown, { preview: true })
  .use(rehypeDemoteH1)
  .use(rehypeStringify);

export async function previewMarkdown(body: string) {
  const rendered = String(await renderer.process(body));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark}body{margin:1rem;font:1rem/1.65 system-ui;overflow-wrap:anywhere}
pre{overflow:auto;background:color-mix(in srgb, CanvasText 8%, Canvas);padding:.8rem}img,table{max-width:100%}
table{display:block;overflow:auto;border-collapse:collapse}td,th{border:1px solid GrayText;padding:.25rem .5rem}
blockquote{margin-inline:.5rem;padding-inline:1rem;border-inline-start:2px solid GrayText}
</style></head><body>${rendered}</body></html>`;
}

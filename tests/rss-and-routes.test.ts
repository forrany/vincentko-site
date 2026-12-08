import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { buildRssItems } from '../src/lib/content';
import { isExternalUrl, rehypeExternalImageNoReferrer } from '../src/lib/markdown';
import { postFrontmatterSchema } from '../src/lib/schemas';

describe('buildRssItems', () => {
  it('uses the frontmatter slug and canonical encoded URLs, sorted without drafts', () => {
    const posts = [
      { id: 'not-the-slug', data: postFrontmatterSchema.parse({ slug: 'FreeGPT', title: 'FreeGPT', publishedAt: '2023-01-01' }) },
      { id: 'draft', data: postFrontmatterSchema.parse({ slug: 'draft', title: 'Draft', publishedAt: '2026-12-08', draft: true }) },
      { id: 'zh', data: postFrontmatterSchema.parse({ slug: '你好-世界', title: '你好', publishedAt: '2024-01-01', summary: '概要' }) },
    ];
    expect(buildRssItems(posts, 'https://vincentko.top')).toEqual([
      { title: '你好', link: 'https://vincentko.top/archives/%E4%BD%A0%E5%A5%BD-%E4%B8%96%E7%95%8C', pubDate: new Date('2024-01-01'), description: '概要' },
      { title: 'FreeGPT', link: 'https://vincentko.top/archives/FreeGPT', pubDate: new Date('2023-01-01') },
    ]);
  });
});

describe('external image policy', () => {
  it.each([
    ['http://example.com/image.png', true],
    ['HTTPS://example.com/image.png', true],
    ['/upload/my-pic.png', false],
    ['/works/weaver/cover.png', false],
    ['//example.com/image.png', false],
    ['https://', false],
    ['data:image/png;base64,abc', false],
  ])('classifies %s as external: %s', (url, external) => {
    expect(isExternalUrl(url)).toBe(external);
  });

  it('updates HAST properties on Markdown images without changing local ones', () => {
    const processor = unified().use(remarkParse).use(remarkRehype).use(rehypeExternalImageNoReferrer);
    const tree = processor.runSync(processor.parse('![external](https://cos.example/image.png) ![local](/upload/image.png)'));
    expect(tree.children[0]).toMatchObject({ children: [
      { tagName: 'img', properties: { src: 'https://cos.example/image.png', referrerPolicy: 'no-referrer', loading: 'lazy' } },
      { type: 'text' },
      { tagName: 'img', properties: { src: '/upload/image.png', alt: 'local' } },
    ] });
    expect(JSON.stringify(tree).match(/no-referrer/g)).toHaveLength(1);
    expect(JSON.stringify(tree).match(/"loading":"lazy"/g)).toHaveLength(1);
  });

  it('handles raw HTML images while preserving other attributes and escaped code', () => {
    const processor = unified()
      .use(remarkParse)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeExternalImageNoReferrer)
      .use(rehypeStringify);
    const html = String(processor.processSync([
      '<figure><IMG SRC=\'https://cos.example/raw.png\' width="200" style="zoom:50%" referrerpolicy="origin" loading="eager">',
      '<img src="/works/weaver/cover.png"></figure>',
      '',
      'Example: `<img src="https://cos.example/code.png">`',
    ].join('\n')));
    expect(html).toContain('<img src="https://cos.example/raw.png" width="200" style="zoom:50%" referrerpolicy="no-referrer" loading="lazy">');
    expect(html).toContain('<img src="/works/weaver/cover.png">');
    expect(html).toContain('<code>&#x3C;img src="https://cos.example/code.png"></code>');
  });
});

import { describe, expect, it } from 'vitest';
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { rehypeDemoteH1, rehypeExternalImageNoReferrer } from '../src/lib/markdown';
import { estimateReadingMinutes, formatIsoDateTime } from '../src/lib/text';
import { buildToc, nestToc } from '../src/lib/toc';

describe('rehypeDemoteH1', () => {
  const render = (markdown: string) =>
    String(
      unified()
        .use(remarkParse)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeExternalImageNoReferrer)
        .use(rehypeDemoteH1)
        .use(rehypeStringify)
        .processSync(markdown)
    );

  it('turns body h1s (Markdown and raw HTML) into h2s and leaves other levels alone', () => {
    const html = render('# 标题\n\n## 小节\n\n### 细节\n\n<h1>Raw</h1>\n\n<img src="https://cos.example/a.png">');
    expect(html).not.toMatch(/<h1/);
    expect(html).toContain('<h2>标题</h2>');
    expect(html).toContain('<h2>小节</h2>');
    expect(html).toContain('<h3>细节</h3>');
    expect(html).toContain('<h2>Raw</h2>');
    expect(html).toContain('referrerpolicy="no-referrer"');
  });
});

describe('buildToc', () => {
  const heading = (depth: number, text: string) => ({ depth, slug: text.toLowerCase(), text });

  it('keeps h2/h3 with h3 nested, and skips other levels', () => {
    expect(buildToc([heading(1, 'Title'), heading(2, 'A'), heading(3, 'A1'), heading(4, 'deep'), heading(2, 'B')])).toEqual([
      { slug: 'a', text: 'A', level: 0 },
      { slug: 'a1', text: 'A1', level: 1 },
      { slug: 'b', text: 'B', level: 0 },
    ]);
  });

  it('promotes h3s to the top level when the page has no h2', () => {
    expect(buildToc([heading(3, 'One'), heading(3, 'Two')]).map(({ level }) => level)).toEqual([0, 0]);
  });

  it('renders nothing below the minimum count', () => {
    expect(buildToc([heading(2, 'Only')])).toEqual([]);
    expect(buildToc([])).toEqual([]);
    expect(buildToc([heading(2, 'A'), heading(2, 'B')], { minItems: 3 })).toEqual([]);
  });

  it('collapses whitespace and drops empty headings', () => {
    expect(buildToc([heading(2, '  a \n b '), { depth: 2, slug: '', text: 'x' }, heading(2, 'c')])).toEqual([
      { slug: '  a \n b '.toLowerCase(), text: 'a b', level: 0 },
      { slug: 'c', text: 'c', level: 0 },
    ]);
  });
});

describe('nestToc', () => {
  it('nests h3 entries under the preceding h2, keeping leading h3s at the top', () => {
    const tree = nestToc([
      { slug: 'lead', text: 'Lead', level: 1 },
      { slug: 'a', text: 'A', level: 0 },
      { slug: 'a1', text: 'A1', level: 1 },
      { slug: 'a2', text: 'A2', level: 1 },
      { slug: 'b', text: 'B', level: 0 },
    ]);
    expect(tree.map(({ slug, children }) => [slug, children.map((child) => child.slug)])).toEqual([
      ['lead', []],
      ['a', ['a1', 'a2']],
      ['b', []],
    ]);
  });
});

describe('estimateReadingMinutes', () => {
  it('counts CJK characters and Latin words separately, at least one minute', () => {
    expect(estimateReadingMinutes('')).toBe(1);
    expect(estimateReadingMinutes('字'.repeat(800))).toBe(2);
    expect(estimateReadingMinutes(Array.from({ length: 440 }, () => 'word').join(' '))).toBe(2);
    // 400 characters + 220 words = 2 minutes; either alone would be 1.
    expect(estimateReadingMinutes(`${'字'.repeat(400)} ${Array.from({ length: 220 }, () => 'word').join(' ')}`)).toBe(2);
  });

  it('skips fenced code', () => {
    const code = '```js\n' + 'const x = 1;\n'.repeat(2000) + '```';
    expect(estimateReadingMinutes(`短文\n\n${code}`)).toBe(1);
  });
});

describe('formatIsoDateTime', () => {
  it('formats 24-hour times in Asia/Shanghai', () => {
    expect(formatIsoDateTime(new Date('2026-12-08T00:00:00Z'))).toBe('2026-12-08 08:00');
    expect(formatIsoDateTime(new Date('2026-12-08T16:00:00Z'))).toBe('2026-12-09 00:00');
    expect(formatIsoDateTime(new Date('nope'))).toBeUndefined();
  });
});

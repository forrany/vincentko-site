import { describe, it, expect } from 'vitest';
import { formatIsoDate, markdownToPlainText, truncateText } from '../src/lib/text';

describe('markdownToPlainText', () => {
  it('strips headings, emphasis, links and inline code but keeps their text', () => {
    expect(
      markdownToPlainText('# 标题\n\n一段**加粗**、*斜体*、~~删除~~和[链接](https://example.com "title")，以及 `code`。')
    ).toBe('标题 一段加粗、斜体、删除和链接，以及 code。');
  });

  it('drops fenced code blocks, images, HTML tags and comments entirely', () => {
    const markdown = [
      '开头',
      '```bash',
      'rm -rf / # never',
      '```',
      '~~~',
      'tilde fence',
      '~~~',
      '![截图](https://pic.example.com/a.png)',
      '<img src="/upload/b.png" alt="b" />',
      '<!-- 私人备注 -->',
      '<details><summary>折叠</summary>内容</details>',
      '结尾',
    ].join('\n');

    expect(markdownToPlainText(markdown)).toBe('开头 折叠 内容 结尾');
  });

  it('removes blockquote, list and table syntax', () => {
    const markdown = [
      '> 引用一句话',
      '',
      '- 第一项',
      '* 第二项',
      '1. 第三项',
      '',
      '| 名称 | 数量 |',
      '| :--- | ---: |',
      '| 苹果 | 3 |',
      '',
      '---',
    ].join('\n');

    expect(markdownToPlainText(markdown)).toBe('引用一句话 第一项 第二项 第三项 名称 数量 苹果 3');
  });

  it('keeps snake_case identifiers and arithmetic intact', () => {
    expect(markdownToPlainText('调用 `get_user_name` 和 some_var_name，计算 2 * 3 * 4。')).toBe(
      '调用 get_user_name 和 some_var_name，计算 2 * 3 * 4。'
    );
  });

  it('removes MDX import/export lines, footnote markers and reference definitions', () => {
    const markdown = [
      "import Callout from '../components/Callout.astro';",
      'export const meta = { draft: false };',
      '',
      '正文[^1]引用了[文档][docs]。',
      '',
      '[docs]: https://docs.example.com',
      '[^1]: 脚注内容',
    ].join('\n');

    expect(markdownToPlainText(markdown)).toBe('正文引用了文档。 脚注内容');
  });

  it('decodes common HTML entities', () => {
    expect(markdownToPlainText('A &amp; B &lt;tag&gt; &quot;q&quot; &#39;s&#39;&nbsp;end')).toBe(
      'A & B <tag> "q" \'s\' end'
    );
  });

  it('returns an empty string for empty input', () => {
    expect(markdownToPlainText('')).toBe('');
    expect(markdownToPlainText('   \n\n  ')).toBe('');
  });
});

describe('truncateText', () => {
  it('returns short text unchanged apart from whitespace collapsing', () => {
    expect(truncateText('  hello \n world  ', 20)).toBe('hello world');
  });

  it('cuts CJK text at the limit and appends a single ellipsis', () => {
    expect(truncateText('一二三四五六七八九十', 5)).toBe('一二三四五…');
  });

  it('drops trailing punctuation and opening brackets before the ellipsis', () => {
    expect(truncateText('第一句。第二句，第三句', 4)).toBe('第一句…');
    expect(truncateText('前文（括号里的内容）', 3)).toBe('前文…');
  });

  it('backs off to the previous space instead of splitting a Latin word', () => {
    expect(truncateText('The quick brown fox jumps over the lazy dog', 17)).toBe('The quick brown…');
  });

  it('cuts mid-word only when there is no reasonable boundary', () => {
    expect(truncateText('Supercalifragilisticexpialidocious', 10)).toBe('Supercalif…');
  });

  it('never splits emoji or other grapheme clusters', () => {
    expect(truncateText('织雀👨‍👩‍👧‍👦与标签页', 3)).toBe('织雀👨‍👩‍👧‍👦…');
  });
});

describe('formatIsoDate', () => {
  it('formats a date as YYYY-MM-DD in Asia/Shanghai by default', () => {
    expect(formatIsoDate(new Date('2026-12-08'))).toBe('2026-12-08');
    expect(formatIsoDate(new Date('2026-08-26T18:30:00Z'))).toBe('2026-08-27');
  });

  it('accepts an explicit time zone', () => {
    expect(formatIsoDate(new Date('2026-08-26T18:30:00Z'), 'UTC')).toBe('2026-08-26');
  });

  it('returns undefined for an invalid date', () => {
    expect(formatIsoDate(new Date('not a date'))).toBeUndefined();
  });
});

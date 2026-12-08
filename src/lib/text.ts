/**
 * Plain-text helpers shared by the ⌘K search index and, later, cards, RSS
 * descriptions and meta descriptions. Pure and dependency-free so they run in
 * Vitest, at build time and in the browser alike.
 */

/** The author publishes from China, so every displayed date follows Asia/Shanghai. */
export const SITE_TIME_ZONE = 'Asia/Shanghai';

const PLACEHOLDER = '\u0000';
const PLACEHOLDER_PATTERN = /\u0000(\d+)\u0000/g;

const NAMED_ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Reduces Markdown/MDX to readable plain text for excerpts and search.
 *
 * Fenced code, images, HTML comments, MDX `import`/`export` lines and link
 * reference definitions are dropped entirely (they never read well in a
 * summary and may contain URLs or snippets); everything else keeps its text.
 */
export function markdownToPlainText(markdown: string): string {
  if (!markdown) return '';

  const protectedText: string[] = [];
  const protect = (value: string) => {
    protectedText.push(value);
    return `${PLACEHOLDER}${protectedText.length - 1}${PLACEHOLDER}`;
  };

  let text = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

  text = text
    // Fenced code blocks (``` or ~~~); an unclosed fence runs to the end, as in CommonMark.
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, ' ')
    .replace(/^(?:import|export)\s[^\n]*$/gm, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Inline code and backslash escapes must survive the emphasis rules untouched.
    .replace(/`([^`\n]+)`/g, (_, code: string) => protect(code.trim()))
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, (_, char: string) => protect(char))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, ' ')
    // Footnote definitions keep their text; references to them disappear.
    .replace(/^ {0,3}\[\^[^\]]+\]:[ \t]*/gm, '')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/^ {0,3}\[[^\]]+\]:[ \t]*\S+(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/gm, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    // Block syntax. Thematic breaks go before list markers so `- - -` is not read as a list.
    .replace(/^ {0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^ {0,3}(?:=+|-+)[ \t]*$/gm, ' ')
    .replace(/^ {0,3}(?:[-*_][ \t]*){3,}$/gm, ' ')
    .replace(/^ {0,3}(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, ' ')
    .replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/\|/g, ' ')
    // Inline emphasis. Underscores only count at word boundaries, so snake_case survives.
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/gmu, '$1$2')
    .replace(/\*(?=\S)(.+?)(?<=\S)\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}_])/gmu, '$1$2')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1')
    // Entities last (`&amp;` at the very end) so `&amp;lt;` decodes to `&lt;`, not `<`.
    .replace(/&#(\d+);/g, (match, code: string) => fromCodePoint(Number(code)) ?? match)
    .replace(/&#x([\da-f]+);/gi, (match, code: string) => fromCodePoint(parseInt(code, 16)) ?? match)
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&amp;/g, '&');

  return text
    .replace(PLACEHOLDER_PATTERN, (_, index: string) => protectedText[Number(index)] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fromCodePoint(code: number): string | undefined {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
}

/** Characters that should never sit right before the ellipsis. */
const TRAILING_BREAK = /[\s,，、;；:：.。!！?？…·\-–—~～(（[［{｛【「『《〈“‘]+$/u;
/** Letters and digits of space-separated scripts, where a cut mid-word reads badly. */
const WORD_GRAPHEME = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Nd}]/u;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined;

/** Grapheme clusters of `text` with their UTF-16 start index (code points as a fallback). */
export function segmentGraphemes(text: string): Array<{ segment: string; index: number }> {
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), ({ segment, index }) => ({ segment, index }));
  }
  const segments: Array<{ segment: string; index: number }> = [];
  let index = 0;
  for (const segment of text) {
    segments.push({ segment, index });
    index += segment.length;
  }
  return segments;
}

/** True for a letter or digit of a space-separated script (Latin, Greek, Cyrillic). */
export function isWordGrapheme(grapheme: string | undefined): boolean {
  return grapheme !== undefined && WORD_GRAPHEME.test(grapheme);
}

function toGraphemes(text: string): string[] {
  return segmentGraphemes(text).map(({ segment }) => segment);
}

/**
 * Collapses whitespace and, when the text is longer than `maxLength` graphemes,
 * cuts it with a single trailing `…`. CJK text is cut exactly at the limit; Latin
 * words are kept whole when a space sits in the last 40% of the allowance; pausing
 * punctuation and opening brackets never dangle before the ellipsis.
 */
export function truncateText(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const graphemes = toGraphemes(normalized);
  if (graphemes.length <= maxLength) return normalized;

  let kept = graphemes.slice(0, Math.max(0, maxLength));
  const last = kept.at(-1);
  const next = graphemes[kept.length];
  if (isWordGrapheme(last) && isWordGrapheme(next)) {
    const lastSpace = kept.lastIndexOf(' ');
    if (lastSpace >= Math.ceil(maxLength * 0.6)) kept = kept.slice(0, lastSpace);
  }

  const head = kept.join('');
  return `${head.replace(TRAILING_BREAK, '') || head.trimEnd()}…`;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** Formats a date as `YYYY-MM-DD` in the given time zone (Asia/Shanghai by default). */
export function formatIsoDate(date: Date, timeZone: string = SITE_TIME_ZONE): string | undefined {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return undefined;

  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatters.set(timeZone, formatter);
  }

  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Han, kana and hangul: read character by character rather than word by word. */
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

export interface ReadingSpeed {
  /** CJK characters per minute. */
  charactersPerMinute?: number;
  /** Space-separated words per minute. */
  wordsPerMinute?: number;
}

/**
 * Whole minutes to read a Markdown body (at least 1). CJK characters and Latin
 * words are counted separately so mixed Chinese/English text is not undercounted;
 * fenced code is skipped, as readers skim it.
 */
export function estimateReadingMinutes(
  markdown: string,
  { charactersPerMinute = 400, wordsPerMinute = 220 }: ReadingSpeed = {}
): number {
  const text = markdownToPlainText(markdown);
  const characters = text.match(CJK_CHARACTER)?.length ?? 0;
  const words = text.replace(CJK_CHARACTER, ' ').match(WORD)?.length ?? 0;
  return Math.max(1, Math.ceil(characters / charactersPerMinute + words / wordsPerMinute));
}

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

/** Formats a timestamp as `YYYY-MM-DD HH:mm` (24-hour) in the given time zone. */
export function formatIsoDateTime(date: Date, timeZone: string = SITE_TIME_ZONE): string | undefined {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return undefined;

  let formatter = dateTimeFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    dateTimeFormatters.set(timeZone, formatter);
  }

  const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

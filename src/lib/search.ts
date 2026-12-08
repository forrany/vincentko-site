/**
 * Static ⌘K search: the index is built once at build time
 * (`src/pages/search-index.json.ts`) and filtered in the browser by
 * `SearchDialog.tsx`. Everything here is pure and dependency-free.
 */
import type { PostFrontmatter, WorkFrontmatter } from './schemas';
import {
  formatIsoDate,
  isWordGrapheme,
  markdownToPlainText,
  segmentGraphemes,
  truncateText,
} from './text';

export interface SearchEntry {
  type: 'post' | 'work';
  title: string;
  url: string;
  summary: string;
  tags: string[];
  /** `YYYY-MM-DD` in Asia/Shanghai. */
  date?: string;
  /**
   * Plain-text body for full-text matching. Markdown syntax, HTML and fenced code
   * are removed and whitespace is collapsed; omitted when the body is empty.
   */
  content?: string;
}

/** The slice of a `getCollection('posts')` entry the index needs. */
export interface SearchablePost {
  data: Pick<PostFrontmatter, 'title' | 'slug' | 'publishedAt' | 'summary' | 'tags' | 'draft'>;
  body?: string;
}

/** The slice of a `getCollection('works')` entry the index needs. */
export interface SearchableWork {
  data: Pick<
    WorkFrontmatter,
    'title' | 'slug' | 'tagline' | 'techStack' | 'publishedAt' | 'featuredOrder'
  >;
  body?: string;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface FilterOptions {
  /** Maximum number of results (defaults to `DEFAULT_SEARCH_LIMIT`). */
  limit?: number;
}

export interface MatchContextOptions {
  /** Characters of context kept on each side of the match. */
  radius?: number;
}

/** Summaries are capped in graphemes (one CJK character = one grapheme). */
export const SEARCH_SUMMARY_MAX_LENGTH = 120;
export const DEFAULT_SEARCH_LIMIT = 20;
export const MATCH_CONTEXT_RADIUS = 36;

/**
 * Builds the static index: works first (by `featuredOrder`), then published posts
 * newest first. Drafts never enter the index. Every entry carries its cleaned body
 * as `content`; posts without a `summary` use the start of that body instead.
 */
export function buildSearchIndex(
  posts: readonly SearchablePost[],
  works: readonly SearchableWork[]
): SearchEntry[] {
  const workEntries = [...works]
    .sort(
      (a, b) =>
        a.data.featuredOrder - b.data.featuredOrder ||
        b.data.publishedAt.getTime() - a.data.publishedAt.getTime()
    )
    .map(({ data, body }) =>
      createEntry(
        {
          type: 'work',
          title: data.title,
          url: `/works/${data.slug}`,
          summary: truncateText(data.tagline, SEARCH_SUMMARY_MAX_LENGTH),
          tags: [...data.techStack],
        },
        data.publishedAt,
        markdownToPlainText(body ?? '')
      )
    );

  const postEntries = posts
    .filter(({ data }) => !data.draft)
    .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime())
    .map(({ data, body }) => {
      const content = markdownToPlainText(body ?? '');
      return createEntry(
        {
          type: 'post',
          title: data.title,
          url: `/archives/${data.slug}`,
          summary: truncateText(data.summary ?? content, SEARCH_SUMMARY_MAX_LENGTH),
          tags: [...data.tags],
        },
        data.publishedAt,
        content
      );
    });

  return [...workEntries, ...postEntries];
}

function createEntry(
  entry: Omit<SearchEntry, 'date' | 'content'>,
  publishedAt: Date,
  content: string
): SearchEntry {
  const date = formatIsoDate(publishedAt);
  return { ...entry, ...(date ? { date } : {}), ...(content ? { content } : {}) };
}

/* -------------------------------------------------------------------------- */
/* Matching                                                                    */
/* -------------------------------------------------------------------------- */

const WEIGHT = {
  title: 100,
  titlePrefix: 20,
  exactTitle: 80,
  phrase: 40,
  tagExact: 40,
  tag: 25,
  summary: 10,
  body: 4,
} as const;

/** NFKC folds full-width forms (`Ａ` → `A`, `，` → `,`), then case and whitespace. */
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}';
/** Runs of CJK vs. everything else, so `chrome复盘` becomes `chrome` + `复盘`. */
const TOKEN_PATTERN = new RegExp(`[${CJK}]+|[^${CJK}\\s]+`, 'gu');
const EDGE_PUNCTUATION = /^[,.;:!?、。"'“”‘’()[\]{}<>《》「」『』【】…·]+|[,.;:!?、。"'“”‘’()[\]{}<>《》「」『』【】…·]+$/gu;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Splits a query into unique, normalized terms; punctuation-only terms are dropped. */
export function tokenizeQuery(query: string): string[] {
  const terms = (fold(query).match(TOKEN_PATTERN) ?? [])
    .map((term) => term.replace(EDGE_PUNCTUATION, ''))
    .filter((term) => HAS_LETTER_OR_DIGIT.test(term));
  return [...new Set(terms)];
}

interface FoldedFields {
  title: string;
  summary: string;
  tags: string[];
  content: string;
}

/** Entries are immutable data, so folded fields are computed once per entry, not per keystroke. */
const foldedCache = new WeakMap<SearchEntry, FoldedFields>();

function foldedFieldsOf(entry: SearchEntry): FoldedFields {
  let fields = foldedCache.get(entry);
  if (!fields) {
    fields = {
      title: fold(entry.title),
      summary: fold(entry.summary),
      tags: entry.tags.map(fold),
      content: fold(entry.content ?? ''),
    };
    foldedCache.set(entry, fields);
  }
  return fields;
}

interface MatchScore {
  /** Terms found in the title. */
  titleHits: number;
  /** Terms found in the summary or tags. */
  metaHits: number;
  score: number;
}

function scoreEntry(fields: FoldedFields, terms: readonly string[], phrase: string): MatchScore | null {
  let titleHits = 0;
  let metaHits = 0;
  let score = 0;

  for (const term of terms) {
    const inTitle = fields.title.includes(term);
    const tagExact = fields.tags.includes(term);
    const tagPartial = !tagExact && fields.tags.some((tag) => tag.includes(term));
    const inSummary = fields.summary.includes(term);
    const inBody = fields.content.includes(term);

    // Every term has to match somewhere (AND semantics).
    if (!inTitle && !tagExact && !tagPartial && !inSummary && !inBody) return null;

    if (inTitle) {
      titleHits += 1;
      score += WEIGHT.title + (fields.title.startsWith(term) ? WEIGHT.titlePrefix : 0);
    }
    if (tagExact || tagPartial || inSummary) metaHits += 1;
    if (tagExact) score += WEIGHT.tagExact;
    else if (tagPartial) score += WEIGHT.tag;
    if (inSummary) score += WEIGHT.summary;
    if (inBody) score += WEIGHT.body;
  }

  if (fields.title === phrase) score += WEIGHT.exactTitle;
  else if (terms.length > 1 && fields.title.includes(phrase)) score += WEIGHT.phrase;

  return { titleHits, metaHits, score };
}

/**
 * Case-insensitive substring search over title, summary, tags and full body text.
 *
 * Ranking is tiered: entries matching more terms in the title come first, then
 * entries matching more terms in the summary or tags, so body-only matches always
 * rank last. (The weights alone happen to imply this today; the explicit tiers keep
 * it true if they're retuned.) Ties fall back to a weighted score, then index
 * order. A blank query returns `[]`.
 */
export function filterSearchEntries(
  entries: readonly SearchEntry[],
  query: string,
  options: FilterOptions = {}
): SearchEntry[] {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return [];

  const limit = Math.max(0, Math.floor(options.limit ?? DEFAULT_SEARCH_LIMIT));
  const phrase = fold(query);

  const matches: Array<{ entry: SearchEntry; index: number } & MatchScore> = [];
  entries.forEach((entry, index) => {
    const result = scoreEntry(foldedFieldsOf(entry), terms, phrase);
    if (result) matches.push({ entry, index, ...result });
  });

  return matches
    .sort(
      (a, b) =>
        b.titleHits - a.titleHits ||
        b.metaHits - a.metaHits ||
        b.score - a.score ||
        a.index - b.index
    )
    .slice(0, limit)
    .map(({ entry }) => entry);
}

/* -------------------------------------------------------------------------- */
/* Highlighting and match context                                              */
/* -------------------------------------------------------------------------- */

/** Folded text plus, for each of its UTF-16 units, the original grapheme range it came from. */
interface FoldedText {
  text: string;
  starts: number[];
  ends: number[];
}

/**
 * Folds `source` one grapheme at a time (NFKC, then lower case) and records where
 * every folded unit came from. Matches found in the folded text map back to whole
 * original characters even when folding changes the length: `Ｗ` → `w`, `ﬁ` → `fi`,
 * `İ` → `i̇`.
 */
function foldWithMap(source: string): FoldedText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (const { segment, index } of segmentGraphemes(source)) {
    const folded = segment.normalize('NFKC').toLowerCase();
    for (let unit = 0; unit < folded.length; unit += 1) {
      starts.push(index);
      ends.push(index + segment.length);
    }
    text += folded;
  }
  return { text, starts, ends };
}

/** Original `[start, end)` ranges of every term occurrence, sorted and merged. */
function matchRanges(folded: FoldedText, terms: readonly string[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    for (let at = folded.text.indexOf(term); at !== -1; at = folded.text.indexOf(term, at + 1)) {
      ranges.push([folded.starts[at] ?? 0, folded.ends[at + term.length - 1] ?? 0]);
    }
  }

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * Splits `text` into matched / unmatched runs for every query term (case- and
 * width-insensitive), merging overlapping or adjacent matches. Slices always fall
 * on original grapheme boundaries.
 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) return [];

  const terms = tokenizeQuery(query);
  const ranges = terms.length > 0 ? matchRanges(foldWithMap(text), terms) : [];
  if (ranges.length === 0) return [{ text, match: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false });
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}

/** Body text is long, so its folded form is kept per entry once a context is needed. */
const contentFoldCache = new WeakMap<SearchEntry, FoldedText>();

const isSpace = (unit: string | undefined) => unit !== undefined && /\s/.test(unit);

/**
 * Moves a window start that falls inside a Latin word past the rest of that word
 * (and a following space). Mixed text like `generator的` has no space, so the scan
 * stops at the first non-word character instead of running on to the match.
 */
function snapStartToWord(text: string, start: number, limit: number): number {
  if (start === 0 || !isWordGrapheme(text[start - 1]) || !isWordGrapheme(text[start])) return start;
  let next = start;
  while (next < limit && isWordGrapheme(text[next])) next += 1;
  while (next < limit && isSpace(text[next])) next += 1;
  return next;
}

/** Mirror of `snapStartToWord` for the window end (never before `limit`). */
function snapEndToWord(text: string, end: number, limit: number): number {
  if (end >= text.length || !isWordGrapheme(text[end - 1]) || !isWordGrapheme(text[end])) return end;
  let previous = end;
  while (previous > limit && isWordGrapheme(text[previous - 1])) previous -= 1;
  while (previous > limit && isSpace(text[previous - 1])) previous -= 1;
  return previous;
}

/**
 * For a hit whose terms aren't all visible in its title or summary, returns a short
 * window of body text around the first hidden term, cut on grapheme boundaries
 * (and word boundaries for Latin text) with `…` where text was trimmed. Returns
 * `undefined` when every term is already visible or the body doesn't contain one.
 */
export function getMatchContext(
  entry: SearchEntry,
  query: string,
  { radius = MATCH_CONTEXT_RADIUS }: MatchContextOptions = {}
): string | undefined {
  const content = entry.content;
  if (!content) return undefined;

  const visible = `${fold(entry.title)}\n${fold(entry.summary)}`;
  const hidden = tokenizeQuery(query).filter((term) => !visible.includes(term));
  if (hidden.length === 0) return undefined;

  let folded = contentFoldCache.get(entry);
  if (!folded) {
    folded = foldWithMap(content);
    contentFoldCache.set(entry, folded);
  }

  let first = -1;
  let firstEnd = -1;
  for (const term of hidden) {
    const at = folded.text.indexOf(term);
    if (at !== -1 && (first === -1 || at < first)) {
      first = at;
      firstEnd = at + term.length;
    }
  }
  if (first === -1) return undefined;

  const lastUnit = folded.text.length - 1;
  const matchStart = folded.starts[first] ?? 0;
  const matchEnd = folded.ends[firstEnd - 1] ?? content.length;
  const start = snapStartToWord(content, folded.starts[Math.max(0, first - radius)] ?? 0, matchStart);
  const end = snapEndToWord(content, folded.ends[Math.min(lastUnit, firstEnd - 1 + radius)] ?? content.length, matchEnd);

  return `${start > 0 ? '…' : ''}${content.slice(start, end).trim()}${end < content.length ? '…' : ''}`;
}

/* -------------------------------------------------------------------------- */
/* Loading the index in the browser                                            */
/* -------------------------------------------------------------------------- */

export type SearchIndexErrorReason = 'http' | 'network' | 'format';

/** Why `/search-index.json` couldn't be used; `status` is set for HTTP failures. */
export class SearchIndexError extends Error {
  readonly reason: SearchIndexErrorReason;
  readonly status: number | undefined;

  constructor(reason: SearchIndexErrorReason, message: string, status?: number) {
    super(message);
    this.name = 'SearchIndexError';
    this.reason = reason;
    this.status = status;
  }
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

function isSearchEntry(value: unknown): value is SearchEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    (entry.type === 'post' || entry.type === 'work') &&
    typeof entry.title === 'string' &&
    entry.title !== '' &&
    typeof entry.url === 'string' &&
    /^\/(?!\/)/.test(entry.url) &&
    typeof entry.summary === 'string' &&
    Array.isArray(entry.tags) &&
    entry.tags.every((tag) => typeof tag === 'string') &&
    (entry.date === undefined || typeof entry.date === 'string') &&
    (entry.content === undefined || typeof entry.content === 'string')
  );
}

/**
 * Fetches and validates the static index. Malformed entries are dropped; a failed
 * request, a network error or a body that isn't a JSON array rejects with a
 * `SearchIndexError` so the dialog can say what went wrong.
 */
export async function loadSearchIndex(
  url: string,
  fetcher: Fetcher = (input, init) => fetch(input, init)
): Promise<SearchEntry[]> {
  let response: Response;
  try {
    response = await fetcher(url, { headers: { Accept: 'application/json' } });
  } catch (error) {
    throw new SearchIndexError('network', `Search index request failed: ${String(error)}`);
  }

  if (!response.ok) {
    throw new SearchIndexError('http', `Search index request failed (HTTP ${response.status})`, response.status);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new SearchIndexError('format', 'Search index is not valid JSON');
  }
  if (!Array.isArray(data)) throw new SearchIndexError('format', 'Search index is not an array');

  return data.filter(isSearchEntry);
}

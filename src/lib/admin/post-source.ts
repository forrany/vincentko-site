import { isAlias, isMap, isScalar, parseDocument, stringify, visit } from 'yaml';
import type { Frontmatter } from './post-input';

const envelope = /^(\uFEFF?---\r?\n)([\s\S]*?)^(---(?:\r?\n|$))/m;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function parsePost(source: string) {
  const match = envelope.exec(source);
  if (!match || match.index !== 0) return { frontmatter: {}, body: source, readOnly: true };
  const body = source.slice(match[0].length);
  const yaml = parseDocument(match[2]!, { schema: 'core', intAsBigInt: true });
  let safe = isMap(yaml.contents) && !yaml.errors.length && !yaml.warnings.length;
  visit(yaml, {
    Pair(_, pair) {
      if (!isScalar(pair.key) || typeof pair.key.value !== 'string'
        || ['<<', '__proto__', 'constructor', 'prototype'].includes(pair.key.value)) safe = false;
    },
    Node(_, node) {
      if (isAlias(node) || node.tag || ('anchor' in node && node.anchor)
        || (isScalar(node) && ((typeof node.value === 'number' && !Number.isFinite(node.value))
          || (typeof node.value === 'bigint' && !Number.isSafeInteger(Number(node.value)))))) safe = false;
    },
  });
  if (!safe) return { frontmatter: {}, body, readOnly: true };
  const asJson = parseDocument(match[2]!, { schema: 'core' });
  return { frontmatter: asJson.toJS() as Frontmatter, body, readOnly: false };
}

/** Phase 5 supplies the original blob and explicit final frontmatter. */
export function serializePost(frontmatter: Frontmatter, body: string, original?: string) {
  if (original === undefined) {
    const result = `---\n${stringify(frontmatter)}---\n${body}`;
    if (parsePost(result).readOnly) throw new Error('unsafe_frontmatter');
    return result;
  }
  const parsed = parsePost(original);
  const match = envelope.exec(original);
  if (parsed.readOnly || !match) throw new Error('unsafe_frontmatter');
  const [, opening, raw, closing] = match as unknown as [string, string, string, string];
  if (same(parsed.frontmatter, frontmatter)) return opening + raw + closing + body;

  const doc = parseDocument(raw, { schema: 'core' });
  if (!isMap(doc.contents) || doc.contents.flow) throw new Error('unsupported_frontmatter_layout');
  const eol = opening.endsWith('\r\n') ? '\r\n' : '\n';
  const yamlPair = (key: string) => stringify({ [key]: frontmatter[key] }).replaceAll('\n', eol);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const pair of doc.contents.items) {
    if (!isScalar(pair.key) || !pair.key.range) throw new Error('unsupported_frontmatter_layout');
    const key = String(pair.key.value);
    if (same(parsed.frontmatter[key], frontmatter[key])) continue;
    const start = pair.key.range[0];
    const next = raw.indexOf('\n', Math.max(pair.value && 'range' in pair.value ? (pair.value.range?.[1] ?? start) - 1 : start, start));
    edits.push({ start, end: next < 0 ? raw.length : next + 1, text: Object.hasOwn(frontmatter, key) ? yamlPair(key) : '' });
  }
  let updated = raw;
  for (const { start, end, text } of edits.reverse()) updated = updated.slice(0, start) + text + updated.slice(end);
  for (const key of Object.keys(frontmatter)) {
    if (!Object.hasOwn(parsed.frontmatter, key)) updated += yamlPair(key);
  }
  const result = opening + updated + closing + body;
  const roundTrip = parsePost(result);
  if (roundTrip.readOnly || roundTrip.body !== body || Object.keys(roundTrip.frontmatter).length !== Object.keys(frontmatter).length
    || Object.keys(frontmatter).some((key) => !same(roundTrip.frontmatter[key], frontmatter[key]))) throw new Error('unsafe_serialization');
  return result;
}

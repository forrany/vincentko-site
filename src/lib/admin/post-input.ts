import { postFrontmatterSchema } from '../schemas';

export type Frontmatter = Record<string, unknown>;
export const POST_BODY_BYTES = 384 * 1024;
export const POST_JSON_BYTES = 3 * 1024 * 1024;
export const fields = ['title', 'slug', 'publishedAt', 'updatedAt', 'summary', 'tags', 'category', 'cover', 'lang', 'relatedWork'] as const;
const textFields = new Set<string>(fields.filter((field) => field !== 'tags'));
const encoder = new TextEncoder();

export function slugKey(value: unknown) {
  if (typeof value !== 'string') return;
  const slug = value.normalize('NFC');
  if (encoder.encode(slug).length <= 252 && postFrontmatterSchema.shape.slug.safeParse(slug).success) return slug;
}

export function safeCover(value: string) {
  if (/[\\\s\p{Cc}]/u.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validBody(body: unknown): body is string {
  return typeof body === 'string' && encoder.encode(body).length <= POST_BODY_BYTES;
}

export function readDraftInput(input: Frontmatter) {
  const { frontmatter, body } = input;
  if (!frontmatter || typeof frontmatter !== 'object' || Array.isArray(frontmatter) || !validBody(body)
    || encoder.encode(JSON.stringify(frontmatter)).length > 64 * 1024) return;
  const data = frontmatter as Frontmatter;
  for (const [key, value] of Object.entries(data)) {
    if (textFields.has(key) && (typeof value !== 'string' || value.length > 8192)) return;
    if (key === 'tags' && (!Array.isArray(value) || value.length > 100
      || !value.every((tag) => typeof tag === 'string' && tag.length <= 256))) return;
    if (key === 'draft' && typeof value !== 'boolean') return;
  }
  if (data.slug && !slugKey(data.slug)) return;
  if (data.cover && !safeCover(data.cover as string)) return;
  return { frontmatter: data, body };
}

const dateParts = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export function shanghaiDate(text: unknown) {
  if (typeof text !== 'string') return;
  const match = dateParts.exec(text);
  if (!match) return;
  const [, day, hour = '00:00', seconds = '00', fraction = '', zone = '+08:00'] = match;
  const local = `${day}T${hour}:${seconds}`;
  const checked = new Date(local + 'Z');
  if (!Number.isFinite(+checked) || checked.toISOString().slice(0, 19) !== local) return;
  const instant = new Date(local + fraction + zone);
  if (Number.isFinite(+instant)) return instant;
}

export function shanghaiDisplay(text: unknown) {
  const date = shanghaiDate(text);
  return date ? new Date(+date + 8 * 3600_000).toISOString().slice(0, 16) : '';
}

export function validateForPublish(frontmatter: Frontmatter, now = Date.now()) {
  const publishedAt = shanghaiDate(frontmatter.publishedAt);
  const updatedAt = shanghaiDate(frontmatter.updatedAt);
  const slug = slugKey(frontmatter.slug);
  if (!slug || !publishedAt || +publishedAt > now || (frontmatter.updatedAt !== undefined && !updatedAt)
    || (frontmatter.cover !== undefined && (typeof frontmatter.cover !== 'string' || !safeCover(frontmatter.cover)))) return;
  const result = postFrontmatterSchema.safeParse({ ...frontmatter, slug, publishedAt, updatedAt });
  return result.success ? result.data : undefined;
}

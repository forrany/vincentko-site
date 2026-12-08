import TurndownService from 'turndown';
import { postFrontmatterSchema } from '../../src/lib/schemas.ts';

const plurals = { Post: 'posts', Snapshot: 'snapshots', Category: 'categories', Tag: 'tags' };
export const haloPrefix = (kind) => `/registry/content.halo.run/${plurals[kind]}/`;

const markdown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
markdown.remove(['script', 'style', 'iframe', 'object']);

// Halo 2.20 SnapshotServiceImpl applies the release delta to the base snapshot.
// parentSnapshotName is revision history, not the delta source.
function restoreRaw(snapshots, released, baseName, postName) {
  function lookup(name) {
    const snapshot = snapshots.get(name)?.spec;
    if (typeof snapshot?.rawPatch !== 'string') throw new Error(`Missing raw snapshot ${name} for ${postName}`);
    const subject = snapshot.subjectRef;
    if (subject && (subject.kind !== 'Post' || subject.name !== postName)) {
      throw new Error(`Snapshot ${name} belongs to a different subject`);
    }
    return snapshot;
  }

  const base = lookup(baseName);
  if (base.parentSnapshotName) throw new Error(`Invalid base snapshot for ${postName}`);
  if (released === baseName) return base.rawPatch;
  const changes = JSON.parse(lookup(released).rawPatch);
  // Match Halo PatchUtils.breakLine, including Java Character.isWhitespace semantics.
  const blank = /^[\t-\r\x1c-\x20\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]*$/u;
  const lines = blank.test(base.rawPatch) ? [] : base.rawPatch.split('\n');
  for (const { type, source, target } of changes.sort((a, b) => b.source.position - a.source.position)) {
    const at = source.position;
    if (!['INSERT', 'CHANGE', 'DELETE'].includes(type) ||
        !Number.isInteger(at) || at < 0 || at + source.lines.length > lines.length ||
        source.lines.some((line, index) => lines[at + index] !== line)) {
      throw new Error(`Snapshot delta does not match its base for ${postName}`);
    }
    lines.splice(at, source.lines.length, ...target.lines);
  }
  return lines.join('\n');
}

export function parseHaloExportRows(rows) {
  const records = Object.fromEntries(
    ['Post', 'Snapshot', 'Category', 'Tag'].map((kind) => [kind, new Map()]),
  );
  for (const { name, data } of rows) {
    const kind = Object.keys(records).find((item) => name.startsWith(haloPrefix(item)));
    if (!kind) continue;
    let record = typeof data === 'string' ? JSON.parse(data) : data;
    if (Buffer.isBuffer(data)) record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    records[kind].set(name.slice(haloPrefix(kind).length), record);
  }

  const exported = [];
  const skipped = [];
  const slugs = new Set();
  const terms = (kind, names) => (names ?? []).map((name) => {
    const label = records[kind].get(name)?.spec?.displayName;
    if (!label) throw new Error(`Missing ${kind} label for ${name}`);
    return label;
  });
  for (const [name, post] of records.Post) {
    const spec = post.spec ?? {};
    const status = post.status ?? {};
    const reason =
      spec.visible === 'PRIVATE' || spec.visible === 'INTERNAL' ? spec.visible :
      spec.deleted === true || post.metadata?.deletionTimestamp ? 'deleted' :
      spec.publish !== true || status.phase !== 'PUBLISHED' ? 'unpublished' :
      spec.visible !== 'PUBLIC' ? 'not-public' : undefined;
    if (reason) {
      skipped.push({ name, reason });
      continue;
    }

    const categories = terms('Category', spec.categories);
    const frontmatter = {
      title: spec.title,
      slug: spec.slug,
      publishedAt: spec.publishTime,
      updatedAt: status.lastModifyTime || spec.updatedAt || undefined,
      summary: status.excerpt || spec.excerpt?.raw || spec.summary || undefined,
      tags: terms('Tag', spec.tags),
      category: categories[0],
      cover: spec.cover || undefined,
      lang: 'zh',
      draft: false,
    };
    postFrontmatterSchema.parse(frontmatter);
    const { slug } = frontmatter;
    if (slugs.has(slug.toLowerCase())) throw new Error(`Duplicate or case-colliding slug: ${slug}`);
    slugs.add(slug.toLowerCase());

    const raw = restoreRaw(records.Snapshot, spec.releaseSnapshot, spec.baseSnapshot, name);
    const rawType = records.Snapshot.get(spec.releaseSnapshot).spec.rawType?.toLowerCase();
    if (!['html', 'markdown'].includes(rawType)) {
      throw new Error(`Unsupported snapshot type for ${slug}: ${rawType}`);
    }
    const body = rawType === 'html' ? markdown.turndown(raw) : raw;
    exported.push({ filename: `${slug}.md`, frontmatter, categories, body });
  }
  return { exported, skipped };
}

import { json, problem, isId } from '../comments-http';
import type { AdminConfig } from './config';
import { drafts } from './post-drafts';
import { githubPosts } from './post-git';
import { fields, readDraftInput, shanghaiDate, slugKey, type Frontmatter } from './post-input';
import { githubToken, type Session } from './session';

export async function articleRepository(config: AdminConfig, session: Session) {
  return githubPosts(config.repoId, await githubToken(config, session));
}
type Repository = Awaited<ReturnType<typeof articleRepository>>;

export async function listPosts(repo: Repository, store: ReturnType<typeof drafts>, page: number, query: string) {
  const [published, saved] = await Promise.all([repo.summaries(), store.list()]);
  const byPath = new Map(saved.filter(({ path }) => path).map((draft) => [draft.path, draft]));
  const paths = new Set(published.map(({ file }) => file.path));
  const rows = [
    ...published.map(({ file, frontmatter, readOnly }) => ({
      id: file.id, path: file.path, blobSha: file.sha, readOnly, online: frontmatter,
      draft: byPath.get(file.path),
    })),
    ...saved.filter(({ path }) => !path || !paths.has(path)).map((draft) => ({
      id: draft.id, path: draft.path, blobSha: null, readOnly: false, online: null, draft,
    })),
  ].map(({ id, path, blobSha, readOnly, online, draft }) => {
    const data = draft?.frontmatter ?? online ?? {};
    const { slug, title, publishedAt, updatedAt, summary, tags, category } = data;
    return { id, path, slug, title, publishedAt, updatedAt, summary, tags, category, readOnly, blobSha,
      onlineDraft: online ? online.draft === true : null, draftId: draft?.id ?? null,
      hasDraftChanges: !!draft && draft.publishedRevision !== draft.revision,
      revision: draft?.revision ?? null, draftUpdatedAt: draft?.updatedAt ?? null };
  }).filter((row) => [row.title, row.path, row.slug, row.summary, row.category, row.tags]
    .some((value) => String(value ?? '').normalize('NFC').toLowerCase().includes(query)))
    .sort((a, b) => (b.draftUpdatedAt ?? +(shanghaiDate(b.publishedAt) ?? 0) / 1000)
      - (a.draftUpdatedAt ?? +(shanghaiDate(a.publishedAt) ?? 0) / 1000) || a.id.localeCompare(b.id));
  return { items: rows.slice((page - 1) * 20, page * 20), page, total: rows.length };
}

export async function postDetail(repo: Repository, store: ReturnType<typeof drafts>, id: string) {
  const file = repo.files.find((entry) => entry.id === id);
  if (!file) return;
  const [published, saved] = await Promise.all([repo.read(file), store.list()]);
  const found = saved.find(({ path }) => path === file.path);
  const draft = found && await store.get(found.id);
  return { id, path: file.path, blobSha: file.sha, ...published, draft: draft || null };
}

async function conflicts(repo: Repository, slug: string | null, ownPath?: string) {
  if (!slug) return false;
  if (repo.occupiedNames.includes(slug + '.md') && ownPath?.normalize('NFC') !== 'src/content/posts/' + slug + '.md') return true;
  return (await repo.summaries()).some(({ file, frontmatter }) => file.path !== ownPath && slugKey(frontmatter.slug) === slug);
}

function mergeFields(previous: Frontmatter, submitted: Frontmatter) {
  const result = { ...previous };
  for (const key of fields) {
    if (Object.hasOwn(submitted, key)) result[key] = submitted[key];
    else delete result[key];
  }
  return result;
}

export async function createDraft(config: AdminConfig, session: Session, input: Frontmatter, now: number) {
  const store = drafts(config);
  const { postId } = input;
  let base: { path: string; sha: string } | undefined;
  let initial = readDraftInput({
    frontmatter: input.frontmatter === undefined ? {} : input.frontmatter,
    body: input.body === undefined ? '' : input.body,
  });
  let repo: Repository | undefined;
  if (postId !== undefined) {
    if (typeof postId !== 'string' || !/^p-[\w-]{43}$/.test(postId)) return problem('post_not_found', 404);
    repo = await articleRepository(config, session);
    const file = repo.files.find(({ id }) => id === postId);
    if (!file) return problem('post_not_found', 404);
    const original = await repo.read(file);
    if (original.readOnly) return problem('post_read_only', 422);
    base = { path: file.path, sha: file.sha };
    initial = readDraftInput({
      frontmatter: input.frontmatter === undefined ? original.frontmatter : input.frontmatter,
      body: input.body === undefined ? original.body : input.body,
    });
    if (initial && input.frontmatter !== undefined) {
      if (initial.frontmatter.slug !== original.frontmatter.slug) return problem('slug_locked', 422);
      initial.frontmatter = mergeFields(original.frontmatter, initial.frontmatter);
    }
  }
  if (!initial) return problem('invalid_draft', 422);
  if (!base) delete initial.frontmatter.draft;
  const slug = slugKey(initial.frontmatter.slug) ?? null;
  if (!base && slug) {
    repo ??= await articleRepository(config, session);
    if (await conflicts(repo, slug)) return problem('slug_conflict', 409);
    initial.frontmatter.slug = slug;
  }
  const draft = await store.create({ ...initial, slug }, now, base);
  if (draft) return json(draft, 201);
  const existing = base && (await store.list()).find(({ path }) => path === base.path);
  return existing ? json({ error: 'revision_conflict', current: await store.get(existing.id) }, 409) : problem('slug_conflict', 409);
}

export async function changeDraft(config: AdminConfig, session: Session, id: unknown,
  input: Frontmatter, now: number, remove: boolean) {
  if (!isId(id)) return problem('draft_not_found', 404);
  const revision = input.revision;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return problem('invalid_revision', 422);
  const store = drafts(config);
  const current = await store.get(id);
  if (!current) return problem('draft_not_found', 404);
  if (current.revision !== revision) return json({ error: 'revision_conflict', current }, 409);
  if (remove) {
    if (await store.delete(id, revision)) return json({ id });
  } else {
    const draft = readDraftInput(input);
    if (!draft) return problem('invalid_draft', 422);
    if (current.path && draft.frontmatter.slug !== current.frontmatter.slug) return problem('slug_locked', 409);
    const frontmatter = mergeFields(current.frontmatter, draft.frontmatter);
    const slug = slugKey(frontmatter.slug) ?? null;
    if (!current.path && slug) {
      if (slug !== slugKey(current.frontmatter.slug) && await conflicts(await articleRepository(config, session), slug)) {
        return problem('slug_conflict', 409);
      }
      frontmatter.slug = slug;
    }
    const saved = await store.update(id, revision, { frontmatter, body: draft.body, slug }, now, current.path);
    if (saved) return json(saved);
  }
  const latest = await store.get(id);
  if (!latest) return problem('draft_not_found', 404);
  if (await config.db.prepare(`SELECT 1 FROM publish_jobs WHERE draft_id = ? AND status IN ('submitted', 'unknown')`)
    .bind(id).first()) return problem('publication_pending', 409);
  return latest.revision !== revision
    ? json({ error: 'revision_conflict', current: latest }, 409)
    : problem('slug_conflict', 409);
}

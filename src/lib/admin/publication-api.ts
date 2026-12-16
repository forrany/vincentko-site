import { isId, json, problem } from '../comments-http';
import type { AdminConfig } from './config';
import { githubPosts } from './post-git';
import { drafts } from './post-drafts';
import { slugKey, validateForPublish, type Frontmatter } from './post-input';
import { parsePost, serializePost } from './post-source';
import { fingerprint, publicationGit } from './publication-git';
import { observe } from './publication-status';
import { publications, publicJob, type Job } from './publication-store';
import { githubToken, type Session } from './session';

const repoName = 'forrany/vincentko-site';
const encoder = new TextEncoder();
const validRevision = (input: unknown): input is number =>
  typeof input === 'number' && Number.isSafeInteger(input) && input > 0;

async function main(config: AdminConfig, token: string) {
  const repo = await githubPosts(config.repoId, token);
  if (repo.name.toLowerCase() !== repoName) throw new Error('invalid_repository');
  return repo;
}

function accepted(job: Job, now: number, created = false) {
  const value = publicJob(job, now);
  if (job.status === 'failed' && !job.commit_sha) {
    const status = job.error === 'github_rejected' ? 502 : 409;
    return json({ ...value, publication: value }, status);
  }
  return json(value, created ? 202 : 200);
}

export async function submitPublication(config: AdminConfig, session: Session, input: Record<string, unknown>, now: number) {
  const { draftId, revision, action, requestId } = input;
  if (!isId(draftId) || !isId(requestId) || !validRevision(revision) || (action !== 'publish' && action !== 'unpublish')) {
    return problem('invalid_publication', 422);
  }
  const store = publications(config);
  const reply = (job: Job, created = false) => job.draft_id === draftId && job.revision === revision && job.action === action
    ? accepted(job, now, created) : problem('request_conflict', 409);
  const prior = await store.priorVersion(requestId, draftId, revision, action);
  if (prior) return reply(prior);
  const draft = await drafts(config).get(draftId);
  if (!draft) return problem('draft_not_found', 404);
  if (draft.revision !== revision) return problem('revision_conflict', 409);
  if (action === 'unpublish' && !draft.path) return problem('not_on_main', 409);

  const token = await githubToken(config, session);
  const repo = await main(config, token);
  const publishSlug = slugKey(draft.frontmatter.slug);
  if (!publishSlug && action === 'publish') return problem('invalid_publication', 422);
  const path = draft.path ?? `src/content/posts/${publishSlug}.md`;
  const file = repo.files.find((entry) => entry.path === path);
  const save = (slug: string, prepared: { digest: string; blob: string } | { error: string }) =>
    store.reserve(draft, requestId, action, path, slug, now, prepared);
  const conflict = async () => {
    const { job, created } = await save(publishSlug ?? '', { error: 'blob_conflict' });
    return job ? reply(job, created) : problem('publication_conflict', 409);
  };
  if (draft.path && (!file || file.sha !== draft.baseBlobSha)) return conflict();
  if (!draft.path && (repo.occupiedNames.includes(publishSlug + '.md') ||
    (await repo.summaries()).some(({ frontmatter }) => slugKey(frontmatter.slug) === publishSlug))) return conflict();
  const source = file && await repo.readSource(file);
  const original = source === undefined ? undefined : parsePost(source);
  if (file && (!original || original.readOnly)) return problem('post_read_only', 422);
  if (action === 'publish' && original && original.frontmatter.slug !== draft.frontmatter.slug) return problem('slug_locked', 409);
  if (action === 'unpublish' && (!original || original.frontmatter.draft === true)) {
    const prior = await store.priorVersion(requestId, draftId, revision, action);
    return prior ? reply(prior) : problem('not_on_main', 409);
  }

  const chosen = action === 'unpublish' ? original! : draft;
  const frontmatter: Frontmatter = { ...chosen.frontmatter, draft: action === 'unpublish' };
  const validated = validateForPublish(frontmatter, now * 1000);
  if (!validated) return problem('invalid_publication', 422);
  if (!file) frontmatter.slug = validated.slug;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = encoder.encode(serializePost(frontmatter, chosen.body, source));
  } catch {
    return problem('post_read_only', 422);
  }
  const { job, created } = await save(String(frontmatter.slug), await fingerprint(bytes));
  if (!job) return problem('publication_conflict', 409);
  if (!created) return reply(job);

  const github = publicationGit(token);
  const result = await github.write(job, bytes).catch(async () =>
    await github.locate(job).catch(() => undefined) ?? { status: 'unknown', error: 'write_uncertain' } as const);
  return accepted(await store.resolve(job, Math.floor(Date.now() / 1000), result), now, true);
}

export async function publicationStatus(config: AdminConfig, session: Session, id: unknown, now: number) {
  const store = publications(config);
  const job = isId(id) && await store.get(id);
  if (!job) return problem('publication_not_found', 404);
  if (!job.commit_sha) return json(publicJob(job, now));
  const github = publicationGit(await githubToken(config, session));
  const next = await observe(job, github, now);
  const changed = Object.entries(next).some(([key, value]) => job[key as keyof Job] !== value);
  return json(publicJob(changed ? await store.progress(job, next, now) : job, now));
}

export async function reconcilePublication(config: AdminConfig, session: Session, id: unknown, now: number) {
  const store = publications(config);
  const job = isId(id) && await store.get(id);
  if (!job) return problem('publication_not_found', 404);
  if (job.status !== 'unknown' && (job.status !== 'submitted' || now - job.updated_s < 60)) return json(publicJob(job, now));
  const github = publicationGit(await githubToken(config, session));
  const result = await github.locate(job).catch(() => undefined);
  return json(publicJob(await store.resolve(job, now, result ?? { status: 'unknown', error: 'write_uncertain' }), now));
}

export async function rebasePublication(config: AdminConfig, session: Session, input: Record<string, unknown>, now: number) {
  const { draftId, revision, blobSha } = input;
  if (!isId(draftId) || !validRevision(revision) || (blobSha !== null && typeof blobSha !== 'string')) {
    return problem('invalid_publication', 422);
  }
  const store = drafts(config);
  const draft = await store.get(draftId);
  if (!draft) return problem('draft_not_found', 404);
  if (draft.revision !== revision) return problem('revision_conflict', 409);
  const repo = await main(config, await githubToken(config, session));
  const file = repo.files.find(({ path }) => path === draft.path);
  if ((file?.sha ?? null) !== blobSha || (draft.path && !file)) return problem('blob_conflict', 409);
  if (file) {
    const original = await repo.read(file);
    if (original.readOnly) return problem('post_read_only', 422);
    if (original.frontmatter.slug !== draft.frontmatter.slug) return problem('slug_locked', 409);
  }
  const updated = await store.rebase(draft, file?.sha ?? null, now);
  return updated ? json(updated) : problem('publication_conflict', 409);
}

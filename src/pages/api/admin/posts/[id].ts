import { articleRepository, postDetail } from '../../../../lib/admin/post-api';
import { drafts } from '../../../../lib/admin/post-drafts';
import { sessionRoute } from '../../../../lib/admin/guard';
import { isId, json, problem } from '../../../../lib/comments-http';
import { publications, publicJob } from '../../../../lib/admin/publication-store';

export const prerender = false;

export const GET = sessionRoute('GET', async ({ params }, config, now, session) => {
  const { id } = params;
  const store = drafts(config);
  const publisher = publications(config);
  const [jobs, verified] = await Promise.all([publisher.recent(), publisher.recent(true)]);
  const lookup = (jobs: typeof verified, draftId?: string, path?: string | null) => {
    const job = jobs.get(draftId ?? '') ?? jobs.get(path ?? '');
    return job ? publicJob(job, now) : null;
  };
  const states = (draftId?: string, path?: string | null) => ({
    publication: lookup(jobs, draftId, path), onlineVersion: lookup(verified, draftId, path),
  });
  if (isId(id)) {
    const draft = await store.get(id);
    if (!draft) return problem('post_not_found', 404);
    if (draft.path) {
      const repo = await articleRepository(config, session);
      const file = repo.files.find(({ path }) => draft.path === path);
      if (file) return json({ id: file.id, path: file.path, blobSha: file.sha, ...await repo.read(file), draft,
        ...states(id, draft.path) });
    }
    return json({ id, path: draft.path, blobSha: null, frontmatter: {}, body: '',
      readOnly: false, draft, ...states(id, draft.path) });
  }
  if (!id || !/^p-[\w-]{43}$/.test(id)) return problem('post_not_found', 404);
  const result = await postDetail(await articleRepository(config, session), store, id);
  return result ? json({ ...result, ...states(result.draft?.id, result.path) }) : problem('post_not_found', 404);
});

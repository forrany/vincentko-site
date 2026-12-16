import { articleRepository, postDetail } from '../../../../lib/admin/post-api';
import { drafts } from '../../../../lib/admin/post-drafts';
import { sessionRoute } from '../../../../lib/admin/guard';
import { isId, json, problem } from '../../../../lib/comments-http';

export const prerender = false;

export const GET = sessionRoute('GET', async ({ params }, config, _now, session) => {
  const { id } = params;
  const store = drafts(config);
  if (isId(id)) {
    const draft = await store.get(id);
    return draft ? json({ id, path: draft.path, blobSha: null, frontmatter: draft.frontmatter, body: draft.body,
      readOnly: false, draft }) : problem('post_not_found', 404);
  }
  if (!id || !/^p-[\w-]{43}$/.test(id)) return problem('post_not_found', 404);
  const result = await postDetail(await articleRepository(config, session), store, id);
  return result ? json(result) : problem('post_not_found', 404);
});

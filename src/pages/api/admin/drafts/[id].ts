import { changeDraft } from '../../../../lib/admin/post-api';
import { drafts } from '../../../../lib/admin/post-drafts';
import { sessionRoute } from '../../../../lib/admin/guard';
import { POST_JSON_BYTES } from '../../../../lib/admin/post-input';
import { isId, json, problem } from '../../../../lib/comments-http';

export const prerender = false;

export const GET = sessionRoute('GET', async ({ params }, config) => {
  const draft = isId(params.id) && await drafts(config).get(params.id);
  return draft ? json(draft) : problem('draft_not_found', 404);
});
export const PUT = sessionRoute('PUT', ({ params }, config, now, session, input) =>
  changeDraft(config, session, params.id, input, now, false), true, POST_JSON_BYTES);
export const DELETE = sessionRoute('DELETE', ({ params }, config, now, session, input) =>
  changeDraft(config, session, params.id, input, now, true));

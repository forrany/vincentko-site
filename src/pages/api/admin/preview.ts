import { sessionRoute } from '../../../lib/admin/guard';
import { POST_JSON_BYTES, validBody } from '../../../lib/admin/post-input';
import { previewMarkdown } from '../../../lib/admin/post-preview';
import { json, problem } from '../../../lib/comments-http';

export const prerender = false;
export const POST = sessionRoute('POST', async (_context, _config, _now, _session, input) => {
  return validBody(input.body) ? json({ html: await previewMarkdown(input.body) }) : problem('invalid_draft', 422);
}, false, POST_JSON_BYTES);

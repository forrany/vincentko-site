import { createDraft } from '../../../../lib/admin/post-api';
import { sessionRoute } from '../../../../lib/admin/guard';
import { POST_JSON_BYTES } from '../../../../lib/admin/post-input';

export const prerender = false;

export const POST = sessionRoute('POST', (_context, config, now, session, input) =>
  createDraft(config, session, input, now), true, POST_JSON_BYTES);

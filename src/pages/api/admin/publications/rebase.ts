import { sessionRoute } from '../../../../lib/admin/guard';
import { rebasePublication } from '../../../../lib/admin/publication-api';

export const prerender = false;
export const POST = sessionRoute('POST', (_context, config, now, session, input) =>
  rebasePublication(config, session, input, now));

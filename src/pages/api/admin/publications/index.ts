import { sessionRoute } from '../../../../lib/admin/guard';
import { submitPublication } from '../../../../lib/admin/publication-api';

export const prerender = false;
export const POST = sessionRoute('POST', (_context, config, now, session, input) =>
  submitPublication(config, session, input, now));

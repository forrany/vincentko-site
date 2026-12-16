import { sessionRoute } from '../../../../../lib/admin/guard';
import { reconcilePublication } from '../../../../../lib/admin/publication-api';

export const prerender = false;
export const POST = sessionRoute('POST', ({ params }, config, now, session) =>
  reconcilePublication(config, session, params.id, now));

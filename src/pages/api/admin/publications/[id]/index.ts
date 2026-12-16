import { sessionRoute } from '../../../../../lib/admin/guard';
import { publicationStatus } from '../../../../../lib/admin/publication-api';

export const prerender = false;
export const GET = sessionRoute('GET', ({ params }, config, now, session) =>
  publicationStatus(config, session, params.id, now));

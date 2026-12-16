import { methodNotAllowed, sessionRoute } from '../../../../lib/admin/guard';

export const prerender = false;
export const POST = sessionRoute('POST', async () => new Response(null, { status: 204 }));
export const ALL = () => methodNotAllowed('POST');

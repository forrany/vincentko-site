import type { APIRoute } from 'astro';
import { adminRoute } from '../../../lib/admin/guard';
import { readSession } from '../../../lib/admin/session';

export const prerender = false;

export const ALL: APIRoute = (context) =>
  adminRoute(context.request.method, async ({ request }, config, now) => {
    if (!await readSession(request, config, now)) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return Response.json({ error: 'not_found' }, { status: 404 });
  })(context);

import type { APIRoute } from 'astro';
import { adminRoute } from '../../lib/admin/guard';
import { readSession } from '../../lib/admin/session';

export const prerender = false;

export const ALL: APIRoute = adminRoute('GET', async ({ request }, config, now) => {
  if (!await readSession(request, config, now)) {
    return new Response(null, { status: 303, headers: { Location: '/admin?login=1' } });
  }
  return new Response('页面不存在', { status: 404 });
});

import { methodNotAllowed, sessionRoute } from '../../../../lib/admin/guard';
import { adminCookie, SESSION_COOKIE } from '../../../../lib/admin/session';

export const prerender = false;
export const POST = sessionRoute('POST', async (_context, { db }, _now, session) => {
  await db.prepare('DELETE FROM admin_sessions WHERE sid_hash = ?').bind(session.sid_hash).run();
  return new Response(null, { status: 204, headers: { 'Set-Cookie': adminCookie(SESSION_COOKIE, '', 0) } });
}, false);
export const ALL = () => methodNotAllowed('POST');

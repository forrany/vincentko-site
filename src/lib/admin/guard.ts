import type { APIRoute } from 'astro';
import { nowSeconds, readJson } from '../comments-http';
import { adminConfig, adminEnv, type AdminConfig } from './config';
import { readSession, type Session, validCsrf } from './session';

type Context = Parameters<APIRoute>[0];
type Handler = (context: Context, config: AdminConfig, now: number) => Promise<Response>;

export function adminRoute(method: string, handler: Handler): APIRoute {
  return async (context) => {
    const config = adminConfig(context.request, adminEnv(context.locals));
    if (!config) return Response.json({ error: 'admin_unavailable' }, { status: 403 });
    if (context.request.method !== method) return methodNotAllowed(method);
    try {
      return await handler(context, config, nowSeconds());
    } catch (error) {
      console.error('admin handler error', error);
      return Response.json({ error: 'admin_unavailable', detail: String(error).slice(0, 160) }, { status: 503 });
    }
  };
}

export function methodNotAllowed(allow: string) {
  return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { Allow: allow } });
}

export function sessionRoute(method: string, handler: (context: Context, config: AdminConfig, now: number,
  session: Session, input: Record<string, unknown>) => Promise<Response>, touch = true, maxBytes?: number): APIRoute {
  return adminRoute(method, async (context, config, now) => {
    const { request } = context;
    const session = await readSession(request, config, now);
    if (!session) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (method === 'GET') return handler(context, config, now, session, {});
    if (!await validCsrf(request, config, session)) return Response.json({ error: 'forbidden' }, { status: 403 });
    const input = await readJson(request, maxBytes);
    if (input instanceof Response) return input;
    const response = await handler(context, config, now, session, input);
    if (touch && response.ok) await readSession(request, config, now, true).catch(() => {});
    return response;
  });
}

export function adminHeaders(response: Response, page: boolean) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Referrer-Policy', 'no-referrer');
  if (page) {
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

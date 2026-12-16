import { defineMiddleware } from 'astro:middleware';
import { adminHeaders } from './lib/admin/guard';

export const onRequest = defineMiddleware(async ({ url }, next) => {
  const page = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
  const api = url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/');
  const response = await next();
  return page || api ? adminHeaders(response, page) : response;
});

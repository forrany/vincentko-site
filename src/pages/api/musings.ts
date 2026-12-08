import type { APIRoute } from 'astro';
import { fetchMusingsWithCache } from '../../lib/blinko';
import type { KVLike } from '../../lib/blinko';

export const prerender = false;

interface MusingsEnv {
  BLINKO_BASE_URL?: string;
  BLINKO_API_TOKEN?: string;
  MUSINGS_KV?: KVLike;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const { env, ctx } = (locals as {
    runtime?: { env?: MusingsEnv; ctx?: { waitUntil?: (promise: Promise<unknown>) => void } };
  }).runtime ?? {};
  const page = Number(url.searchParams.get('page')?.trim() || 1);
  const size = Number(url.searchParams.get('size')?.trim() || 20);
  const result = await fetchMusingsWithCache({
    page,
    size,
    kv: env?.MUSINGS_KV,
    waitUntil: ctx?.waitUntil?.bind(ctx),
    baseUrl: env?.BLINKO_BASE_URL ?? import.meta.env.BLINKO_BASE_URL,
    token: env?.BLINKO_API_TOKEN ?? import.meta.env.BLINKO_API_TOKEN,
  });
  return Response.json(result, {
    status: 200,
    headers: { 'Cache-Control': 'public, max-age=120, s-maxage=300, stale-while-revalidate=3600' },
  });
};

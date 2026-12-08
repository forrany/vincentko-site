import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { buildSearchIndex } from '../lib/search';

/** Emitted once at build time as `/search-index.json`; the ⌘K dialog fetches it lazily. */
export const prerender = true;

export const GET: APIRoute = async () => {
  const [posts, works] = await Promise.all([getCollection('posts'), getCollection('works')]);

  return new Response(JSON.stringify(buildSearchIndex(posts, works)), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};

import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import rss from '@astrojs/rss';
import { buildRssItems } from '../lib/content';

export const GET: APIRoute = async ({ site }) => {
  if (!site) throw new Error('Astro site must be configured for canonical RSS links.');

  return rss({
    title: '闻｜言 · Vincent Ko',
    description: 'Vincent Ko 的工程笔记与长文',
    site,
    trailingSlash: false,
    items: buildRssItems(await getCollection('posts'), site),
  });
};

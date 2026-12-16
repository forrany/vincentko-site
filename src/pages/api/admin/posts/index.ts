import { getCollection } from 'astro:content';
import { articleRepository, listPosts } from '../../../../lib/admin/post-api';
import { drafts } from '../../../../lib/admin/post-drafts';
import { sessionRoute } from '../../../../lib/admin/guard';
import { json, problem } from '../../../../lib/comments-http';
import { publications, publicJob } from '../../../../lib/admin/publication-store';

export const prerender = false;

export const GET = sessionRoute('GET', async ({ url }, config, now, session) => {
  const page = Number(url.searchParams.get('page') ?? '1');
  const query = (url.searchParams.get('q') ?? '').trim().normalize('NFC').toLowerCase();
  if (!Number.isInteger(page) || page < 1 || page > 10000 || query.length > 200) return problem('invalid_page', 400);
  const [result, works, jobs] = await Promise.all([
    articleRepository(config, session).then((repo) => listPosts(repo, drafts(config), page, query)),
    getCollection('works'),
    publications(config).recent(),
  ]);
  const items = result.items.map((item) => {
    const job = jobs.get(item.draftId ?? '') ?? jobs.get(item.path ?? '');
    return { ...item, publication: job ? publicJob(job, now) : null };
  });
  return json({ ...result, items, works: works.map(({ data }) => ({ slug: data.slug, title: data.title })) });
});

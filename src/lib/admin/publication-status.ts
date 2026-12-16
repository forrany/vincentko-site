import { isSha, publicationGit } from './publication-git';
import type { Job, Status } from './publication-store';

interface Run {
  id: number; run_attempt: number; head_sha: string; head_branch: string; status: string; conclusion: string | null;
}

const runStatuses = ['requested', 'waiting', 'pending', 'queued', 'in_progress', 'completed'];
const conclusions = ['success', 'failure', 'cancelled', 'timed_out', 'action_required', 'neutral', 'skipped', 'stale', 'startup_failure'];
const validId = (value: number) => Number.isSafeInteger(value) && value > 0;
const site = 'https://vincentko.top';

async function liveRelease(job: Job, github: ReturnType<typeof publicationGit>): Promise<{
  status: Status; viaNewer: boolean;
} | undefined> {
  const query = '?check=' + crypto.randomUUID();
  const options = { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'Cache-Control': 'no-cache' } } as const;
  async function release(suffix = '') {
    const response = await fetch(site + '/release.json' + query + suffix, options);
    if (response.status !== 200) return;
    const data = await response.json() as { sha?: string };
    if (isSha(data.sha)) return data.sha;
  }
  const sha = await release();
  if (!sha) return;
  const viaNewer = sha !== job.commit_sha;
  if (viaNewer) {
    const comparison = await github.read<{ status: string }>('/compare/' + job.commit_sha + '...' + sha);
    if (comparison.status !== 'ahead') return;
    const file = await github.contents(job.path, sha);
    if (file?.type !== 'file' || file.sha !== job.blob_sha) {
      if (await release('-confirm') === sha) return { status: 'superseded', viaNewer: false };
      return;
    }
  }
  const url = '/archives/' + job.slug;
  const [post, index] = await Promise.all([
    fetch(site + '/archives/' + encodeURIComponent(job.slug) + query, options),
    fetch(site + '/search-index.json' + query, options),
  ]);
  await post.body?.cancel();
  if (index.status !== 200) return;
  const entries: unknown = await index.json();
  if (!Array.isArray(entries) || !entries.every((entry) => entry && ['post', 'work'].includes(entry.type)
    && typeof entry.url === 'string')) return;
  const indexed = entries.some(({ type, url: route }) => type === 'post' && route === url);
  const verified = job.action === 'publish' ? post.status === 200 && indexed : [404, 410].includes(post.status) && !indexed;
  if (verified && await release('-confirm') === sha) return { status: job.action === 'publish' ? 'published' : 'unpublished', viaNewer };
}

export async function observe(job: Job, github: ReturnType<typeof publicationGit>, now: number) {
  const next = { status: job.status, error: job.error, run_id: job.run_id, run_attempt: job.run_attempt,
    run_status: job.run_status, conclusion: job.conclusion, via_newer: job.via_newer };
  const query = new URLSearchParams({ head_sha: job.commit_sha!, branch: 'main', per_page: '100' });
  const listing = await github.read<{ workflow_runs: Run[] }>('/actions/workflows/deploy-pages.yml/runs?' + query)
    .catch(() => undefined);
  const match = listing?.workflow_runs?.filter((run) => run.head_sha === job.commit_sha && run.head_branch === 'main'
    && validId(run.id) && validId(run.run_attempt) && runStatuses.includes(run.status)
    && (job.run_id === null || job.run_id === run.id) && run.run_attempt >= (job.run_attempt ?? 1))
    .sort((a, b) => b.run_attempt - a.run_attempt || b.id - a.id)[0];
  if (match) {
    next.run_id = match.id;
    next.run_attempt = match.run_attempt;
    next.run_status = match.status;
    next.conclusion = match.conclusion && conclusions.includes(match.conclusion) ? match.conclusion : null;
    next.error = null;
    next.status = 'waiting_build';
    if (match.status === 'completed') {
      next.status = next.conclusion === 'success' ? 'verifying' : 'failed';
      if (next.status === 'failed') next.error = 'workflow_failed';
    } else if (match.status === 'in_progress') {
      next.status = 'building';
      const attempt = `/actions/runs/${match.id}/attempts/${match.run_attempt}/jobs`;
      const jobs = await github.read<{ jobs: Array<{ name: string; status: string }> }>(attempt).catch(() => undefined);
      if (jobs?.jobs?.some(({ name, status }) => name === 'deploy' && ['in_progress', 'completed'].includes(status))) {
        next.status = 'deploying';
      }
    }
  }
  const live = await liveRelease(job, github).catch(() => undefined);
  if (live) return { ...next, status: live.status, error: null, via_newer: Number(live.viaNewer) };
  if (job.status === 'published' || job.status === 'unpublished' || job.status === 'superseded') {
    return { ...next, status: job.status, error: job.error };
  }
  if (now - job.created_s >= 45 * 60 && next.status !== 'failed') {
    next.status = 'timeout_unknown';
    next.error = 'verification_timeout';
  }
  return next;
}

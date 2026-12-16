import type { AdminConfig } from './config';
import type { Draft } from './post-drafts';

export type Action = 'publish' | 'unpublish';
export type Status = 'submitted' | 'unknown' | 'waiting_build' | 'building' | 'deploying' | 'verifying'
  | 'published' | 'unpublished' | 'failed' | 'timeout_unknown' | 'superseded';
export interface Job {
  job_id: string; request_id: string; draft_id: string; revision: number; action: Action; path: string; slug: string;
  expected_old_blob: string | null; new_digest: string | null; expected_blob: string | null;
  blob_sha: string | null; commit_sha: string | null; run_id: number | null; run_attempt: number | null;
  run_status: string | null; conclusion: string | null; via_newer: number;
  status: Status; error: string | null; created_s: number; updated_s: number; state_version: number;
}

export const terminal = (status: Status) =>
  ['published', 'unpublished', 'failed', 'timeout_unknown', 'superseded', 'unknown'].includes(status);

export function publicJob(job: Job, now: number) {
  const status = job.status === 'submitted' && now - job.updated_s >= 60 ? 'unknown' : job.status;
  const attempts = Math.floor((now - job.created_s) / 30);
  return {
    id: job.job_id, revision: job.revision, action: job.action, status, error: job.error,
    runId: job.run_id, runAttempt: job.run_attempt, runStatus: job.run_status, conclusion: job.conclusion,
    actionsUrl: job.run_id && `https://github.com/forrany/vincentko-site/actions/runs/${job.run_id}/attempts/${job.run_attempt}`,
    viaNewer: !!job.via_newer, committed: !!job.commit_sha,
    nextPollMs: terminal(status) ? null : Math.min(60_000, 5000 * 2 ** Math.max(0, Math.min(4, attempts))),
  };
}

export function publications({ db, ownerId }: AdminConfig) {
  const get = (id: string) => db.prepare('SELECT * FROM publish_jobs WHERE owner_id = ? AND job_id = ?')
    .bind(ownerId, id).first<Job>();
  const requested = (requestId: string) => db.prepare(`SELECT j.* FROM publish_requests r JOIN publish_jobs j
    ON j.job_id = r.job_id WHERE j.owner_id = ? AND r.request_id = ?`).bind(ownerId, requestId).first<Job>();
  return {
    get, requested,
    async priorVersion(requestId: string, draftId: string, revision: number, action: Action) {
      await db.prepare(`INSERT INTO publish_requests (request_id, job_id) SELECT ?, job_id FROM publish_jobs
        WHERE owner_id = ? AND draft_id = ? AND revision = ? AND action = ? ON CONFLICT DO NOTHING`)
        .bind(requestId, ownerId, draftId, revision, action).run();
      return requested(requestId);
    },
    async recent(verified = false) {
      const { results } = await db.prepare(`SELECT j.* FROM publish_jobs j WHERE j.owner_id = ? AND j.rowid = (
        SELECT MAX(other.rowid) FROM publish_jobs other WHERE other.owner_id = j.owner_id AND other.draft_id = j.draft_id
        AND (? = 0 OR other.status IN ('published', 'unpublished'))
      ) ORDER BY j.rowid`).bind(ownerId, Number(verified)).all<Job>();
      return new Map(results.flatMap((job) => [[job.draft_id, job], [job.path, job]] as const));
    },
    async reserve(draft: Draft, requestId: string, action: Action, path: string, slug: string, now: number,
      prepared: { digest: string; blob: string } | { error: string }) {
      const jobId = crypto.randomUUID();
      const error = 'error' in prepared ? prepared.error : null;
      await db.batch([
        db.prepare(`INSERT INTO publish_jobs
          (job_id, owner_id, request_id, draft_id, revision, action, path, slug, expected_old_blob,
           new_digest, expected_blob, status, error, created_s, updated_s)
          SELECT ?, owner_id, ?, id, revision, ?, ?, ?, base_blob_sha, ?, ?, ?, ?, ?, ?
          FROM post_drafts WHERE owner_id = ? AND id = ? AND revision = ? AND git_path IS ? AND base_blob_sha IS ?
          AND NOT EXISTS (SELECT 1 FROM publish_requests WHERE request_id = ?)
          AND NOT EXISTS (SELECT 1 FROM publish_jobs WHERE path = ? AND status IN ('submitted', 'unknown'))
          ON CONFLICT DO NOTHING`).bind(jobId, requestId, action, path, slug,
          'digest' in prepared ? prepared.digest : null, 'blob' in prepared ? prepared.blob : null,
          error ? 'failed' : 'submitted', error, now, now, ownerId, draft.id, draft.revision,
          draft.path, draft.baseBlobSha, requestId, path),
        db.prepare(`INSERT INTO publish_requests (request_id, job_id) SELECT ?, job_id FROM publish_jobs
          WHERE owner_id = ? AND draft_id = ? AND revision = ? AND action = ? ON CONFLICT DO NOTHING`)
          .bind(requestId, ownerId, draft.id, draft.revision, action),
      ]);
      const job = await requested(requestId);
      return { created: job?.job_id === jobId, job };
    },
    async resolve(job: Job, now: number, result: { commit: string; blob: string } | { status: 'failed' | 'unknown'; error: string }) {
      if ('commit' in result) {
        await db.batch([
          db.prepare(`UPDATE post_drafts SET git_path = ?, base_blob_sha = ?,
            published_revision = CASE WHEN ? = 'publish' THEN ? ELSE published_revision END
            WHERE owner_id = ? AND id = ? AND EXISTS (SELECT 1 FROM publish_jobs
              WHERE job_id = ? AND status IN ('submitted', 'unknown'))`)
            .bind(job.path, result.blob, job.action, job.revision, ownerId, job.draft_id, job.job_id),
          db.prepare(`UPDATE publish_jobs SET commit_sha = ?, blob_sha = ?, status = 'waiting_build', updated_s = ?, error = NULL
            WHERE owner_id = ? AND job_id = ? AND status IN ('submitted', 'unknown')`)
            .bind(result.commit, result.blob, now, ownerId, job.job_id),
        ]);
      } else {
        await db.prepare(`UPDATE publish_jobs SET status = ?, error = ?, updated_s = ?
          WHERE owner_id = ? AND job_id = ? AND status IN ('submitted', 'unknown')`)
          .bind(result.status, result.error, now, ownerId, job.job_id).run();
      }
      return (await get(job.job_id))!;
    },
    async progress(job: Job, next: Pick<Job, 'status' | 'error' | 'run_id' | 'run_attempt' | 'run_status' | 'conclusion' | 'via_newer'>, now: number) {
      await db.prepare(`UPDATE publish_jobs SET status = ?, error = ?, run_id = ?, run_attempt = ?,
        run_status = ?, conclusion = ?, via_newer = ?, updated_s = ?, state_version = state_version + 1
        WHERE owner_id = ? AND job_id = ? AND state_version = ?`)
        .bind(next.status, next.error, next.run_id, next.run_attempt, next.run_status, next.conclusion, next.via_newer,
          now, ownerId, job.job_id, job.state_version).run();
      return (await get(job.job_id))!;
    },
  };
}

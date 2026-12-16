CREATE TABLE publish_jobs (
  job_id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  draft_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  action TEXT NOT NULL CHECK (action IN ('publish', 'unpublish')),
  path TEXT NOT NULL,
  slug TEXT NOT NULL,
  expected_old_blob TEXT,
  new_digest TEXT,
  expected_blob TEXT,
  blob_sha TEXT,
  commit_sha TEXT,
  run_id INTEGER,
  run_attempt INTEGER,
  run_status TEXT,
  conclusion TEXT,
  via_newer INTEGER NOT NULL DEFAULT 0,
  state_version INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN (
    'submitted', 'unknown', 'waiting_build', 'building', 'deploying', 'verifying',
    'published', 'unpublished', 'failed', 'timeout_unknown', 'superseded'
  )),
  error TEXT,
  created_s INTEGER NOT NULL,
  updated_s INTEGER NOT NULL,
  UNIQUE (draft_id, revision, action)
);

CREATE UNIQUE INDEX publish_jobs_pending_path ON publish_jobs(path)
  WHERE status IN ('submitted', 'unknown');
CREATE INDEX publish_jobs_draft ON publish_jobs(owner_id, draft_id, created_s DESC);
CREATE TABLE publish_requests (
  request_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES publish_jobs(job_id)
);

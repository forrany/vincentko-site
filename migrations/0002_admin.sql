CREATE TABLE admin_auth_flows (
  state_hash TEXT PRIMARY KEY NOT NULL,
  browser_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_s INTEGER NOT NULL
);

CREATE INDEX admin_auth_flows_expires ON admin_auth_flows (expires_s);

CREATE TABLE admin_sessions (
  sid_hash TEXT PRIMARY KEY NOT NULL,
  github_user_id INTEGER NOT NULL,
  github_login TEXT NOT NULL,
  token_cipher TEXT NOT NULL,
  iv TEXT NOT NULL,
  last_seen_s INTEGER NOT NULL,
  expires_s INTEGER NOT NULL
);

CREATE INDEX admin_sessions_expires ON admin_sessions (expires_s);

CREATE INDEX comments_article_moderation ON comments (article, state, created_s, id);

-- Keep retry receipts even if the corresponding comment is later removed.
CREATE TABLE admin_reply_requests (
  id TEXT PRIMARY KEY NOT NULL,
  payload_hash TEXT NOT NULL,
  attempt_id TEXT NOT NULL
);

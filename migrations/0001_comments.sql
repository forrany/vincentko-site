CREATE TABLE comments (
  id TEXT PRIMARY KEY NOT NULL,
  article TEXT NOT NULL,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  nick TEXT NOT NULL,
  body TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('published', 'pending', 'deleted')),
  is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1)),
  created_s INTEGER NOT NULL
);

CREATE INDEX comments_article_thread ON comments (article, parent_id, state, created_s DESC, id DESC);
CREATE INDEX comments_moderation ON comments (state, created_s, id);

CREATE TABLE comment_guard (
  id TEXT PRIMARY KEY NOT NULL,
  ip_tag TEXT NOT NULL,
  at_s INTEGER NOT NULL,
  request_tag TEXT NOT NULL UNIQUE,
  content_tag TEXT NOT NULL,
  proof_tag TEXT NOT NULL UNIQUE,
  payload_tag TEXT NOT NULL,
  accepted_state TEXT NOT NULL CHECK (accepted_state IN ('published', 'pending'))
);

CREATE INDEX comment_guard_ip ON comment_guard (ip_tag, at_s);
CREATE INDEX comment_guard_content ON comment_guard (content_tag, at_s);
CREATE INDEX comment_guard_age ON comment_guard (at_s);

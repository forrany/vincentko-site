CREATE TABLE post_drafts (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  slug_key TEXT,
  git_path TEXT UNIQUE,
  base_blob_sha TEXT,
  frontmatter_json TEXT NOT NULL,
  body TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_s INTEGER NOT NULL,
  published_revision INTEGER CHECK (published_revision BETWEEN 1 AND revision),
  CHECK (slug_key IS NULL OR length(slug_key) > 0),
  CHECK ((git_path IS NULL) = (base_blob_sha IS NULL))
);
CREATE UNIQUE INDEX post_drafts_slug ON post_drafts(slug_key) WHERE slug_key IS NOT NULL;
CREATE INDEX post_drafts_owner_updated ON post_drafts(owner_id, updated_s DESC, id);

import type { AdminConfig } from './config';
import type { Frontmatter } from './post-input';

interface DraftRow {
  id: string;
  git_path: string | null;
  base_blob_sha: string | null;
  frontmatter_json: string;
  body: string;
  revision: number;
  updated_s: number;
  published_revision: number | null;
}

function fromRow(row: DraftRow) {
  const { id, git_path, base_blob_sha, frontmatter_json, body, revision, updated_s, published_revision } = row;
  return { id, path: git_path, baseBlobSha: base_blob_sha, frontmatter: JSON.parse(frontmatter_json) as Frontmatter,
    body, revision, updatedAt: updated_s, publishedRevision: published_revision };
}

export type Draft = ReturnType<typeof fromRow>;
export interface DraftInput { frontmatter: Frontmatter; body: string; slug: string | null }

export function drafts({ db, ownerId }: AdminConfig) {
  const unwrap = (row: DraftRow | null) => row && fromRow(row);
  return {
    async list() {
      const found = await db.prepare(`SELECT id, git_path, base_blob_sha, frontmatter_json, '' AS body,
        revision, updated_s, published_revision FROM post_drafts WHERE owner_id = ? ORDER BY updated_s DESC, id`)
        .bind(ownerId).all<DraftRow>();
      return found.results.map(fromRow);
    },
    async get(id: string) {
      return unwrap(await db.prepare('SELECT * FROM post_drafts WHERE id = ? AND owner_id = ?').bind(id, ownerId).first<DraftRow>());
    },
    async create(input: DraftInput, now: number, base?: { path: string; sha: string }) {
      return unwrap(await db.prepare(`INSERT INTO post_drafts
        (id, owner_id, slug_key, git_path, base_blob_sha, frontmatter_json, body, updated_s)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *`)
        .bind(crypto.randomUUID(), ownerId, input.slug, base?.path ?? null, base?.sha ?? null,
          JSON.stringify(input.frontmatter), input.body, now).first<DraftRow>());
    },
    async update(id: string, revision: number, input: DraftInput, now: number, path: string | null) {
      return unwrap(await db.prepare(`UPDATE post_drafts SET slug_key = ?, frontmatter_json = ?, body = ?,
        revision = revision + 1, updated_s = ? WHERE id = ? AND owner_id = ? AND revision = ?
        AND git_path IS ? AND NOT EXISTS (SELECT 1 FROM post_drafts WHERE slug_key = ? AND id <> ?)
        AND NOT EXISTS (SELECT 1 FROM publish_jobs WHERE draft_id = ? AND status IN ('submitted', 'unknown')) RETURNING *`)
        .bind(input.slug, JSON.stringify(input.frontmatter), input.body, now, id, ownerId, revision, path, input.slug, id, id)
        .first<DraftRow>());
    },
    async delete(id: string, revision: number) {
      return db.prepare(`DELETE FROM post_drafts WHERE id = ? AND owner_id = ? AND revision = ?
        AND NOT EXISTS (SELECT 1 FROM publish_jobs WHERE draft_id = ? AND status IN ('submitted', 'unknown')) RETURNING id`)
        .bind(id, ownerId, revision, id).first<{ id: string }>();
    },
    async rebase(draft: Draft, blob: string | null, now: number) {
      return unwrap(await db.prepare(`UPDATE post_drafts SET base_blob_sha = ?, revision = revision + 1, updated_s = ?
        WHERE owner_id = ? AND id = ? AND revision = ? AND git_path IS ? AND base_blob_sha IS ?
        AND NOT EXISTS (SELECT 1 FROM publish_jobs WHERE draft_id = ? AND status IN ('submitted', 'unknown')) RETURNING *`)
        .bind(blob, now, ownerId, draft.id, draft.revision, draft.path, draft.baseBlobSha, draft.id).first<DraftRow>());
    },
  };
}

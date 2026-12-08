# Halo 2 migration

Run the exporter against an isolated PostgreSQL 15.4 copy, never against the source server. With `PGHOST=127.0.0.1`, set `PGPORT`, `PGUSER`, `PGDATABASE`, and the password for the local copy, then run `pnpm migrate:halo [output-dir]`. The exporter uses a read-only transaction, checks its result against SQL counts, and refuses to overwrite existing files. Copy the original upload files separately, then run `pnpm audit:content [posts-dir] [upload-dir]`.

The source uses `extensions(name varchar, data bytea, version bigint)` and `/registry/content.halo.run/{posts,snapshots,categories,tags}/` keys. Data is UTF-8 JSON. A release that differs from the base snapshot stores line deltas relative to `spec.baseSnapshot`, not to `parentSnapshotName` or the draft head. See Halo 2.20's [SnapshotServiceImpl](https://github.com/halo-dev/halo/blob/v2.20.0/application/src/main/java/run/halo/app/content/impl/SnapshotServiceImpl.java) and [PatchUtils](https://github.com/halo-dev/halo/blob/v2.20.0/api/src/main/java/run/halo/app/content/PatchUtils.java). Multi-category posts keep the first label as `category` and preserve all labels as `categories` in YAML.

## Migration record

- PostgreSQL contained 46 Post rows. Exported 31 that were published, public, and not deleted. Skipped 15 by first matching reason, private 1, internal 0, deleted 11, unpublished 3, other visibility 0. No private or internal posts were exported.
- Preserved the exact five slugs from the [GitHub profile](https://github.com/forrany) and six additional canonical slugs containing Chinese characters.
- Copied all three original Halo upload files without renaming them. The structural audit finds no article references to those original files.
- All 15 original `undefined…` COS URLs in `vibe-coding-in-frontend.md`, including the `undefinedtaishan.jpeg` cover, returned HTTP 200 with image MIME types. Removing the prefix from their COS keys gave HTTP 404. The post retains the original URLs, and the audit allowlists only those exact URLs.
- Final structural audit found 31 posts, no local upload references, 181 distinct external URLs, and zero errors or warnings. This audit does not test general external link availability.
- Stopped and removed the temporary database container and deleted the local database copy. No data or services on the source host were changed.

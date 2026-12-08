import { mkdir, writeFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { stringify } from 'yaml';
import { haloPrefix, parseHaloExportRows } from './parser.mjs';

if (!['localhost', '127.0.0.1', '::1'].includes(process.env.PGHOST ?? '')) {
  throw new Error('Set PGHOST to the loopback address of the temporary local Halo copy');
}

const output = resolve(process.argv[2] ?? 'src/content/posts');
const pg = new Client({ connectionTimeoutMillis: 5000 });
await pg.connect();
let result;
let eligible;
try {
  await pg.query('BEGIN READ ONLY');
  const { rows } = await pg.query(
    `SELECT name, data FROM extensions
     WHERE name LIKE ANY($1::text[]) ORDER BY name`,
    [['Post', 'Snapshot', 'Category', 'Tag'].map((kind) => haloPrefix(kind) + '%')],
  );
  result = parseHaloExportRows(rows);
  const count = await pg.query(`
    WITH posts AS (
      SELECT convert_from(data, 'UTF8')::jsonb AS doc
      FROM extensions WHERE name LIKE $1
    )
    SELECT count(*)::int AS total, count(*) FILTER (WHERE
      doc #>> '{spec,visible}' = 'PUBLIC'
      AND doc #> '{spec,publish}' = 'true'::jsonb
      AND doc #>> '{status,phase}' = 'PUBLISHED'
      AND doc #> '{spec,deleted}' IS DISTINCT FROM 'true'::jsonb
      AND doc #>> '{metadata,deletionTimestamp}' IS NULL
    )::int AS eligible
    FROM posts`, [haloPrefix('Post') + '%']);
  eligible = count.rows[0];
} finally {
  await pg.end();
}

const { exported, skipped } = result;
if (exported.length !== eligible.eligible || exported.length + skipped.length !== eligible.total) {
  throw new Error('Export counts disagree with the Postgres eligibility query');
}
await mkdir(output, { recursive: true });
const destinations = exported.map(({ filename }) => resolve(output, filename));
for (const destination of destinations) {
  const existing = await lstat(destination).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (existing) throw new Error(`Refusing to overwrite ${destination}`);
}

for (const [index, { frontmatter, body, categories }] of exported.entries()) {
  // Astro has one primary category. Keep all labels in the file for multi-category posts.
  const metadata = Object.fromEntries(Object.entries(frontmatter).filter(([, value]) => value !== undefined));
  if (categories.length > 1) metadata.categories = categories;
  await writeFile(destinations[index], `---\n${stringify(metadata, { lineWidth: 0 })}---\n\n${body}`, { flag: 'wx' });
}

const skippedByReason = Object.fromEntries(
  ['PRIVATE', 'INTERNAL', 'unpublished', 'deleted', 'not-public'].map((reason) => [reason, 0]),
);
for (const { reason } of skipped) skippedByReason[reason] = (skippedByReason[reason] ?? 0) + 1;
console.log(JSON.stringify({
  totalPosts: eligible.total, publishedPublic: eligible.eligible,
  exported: exported.length, skipped: skipped.length, skippedByReason,
}, null, 2));

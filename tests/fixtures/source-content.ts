import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { postFrontmatterSchema, workFrontmatterSchema } from '../../src/lib/schemas';

const contentDir = fileURLToPath(new URL('../../src/content/', import.meta.url));

function readCollection<T>(name: string, schema: { parse(value: unknown): T }) {
  const dir = join(contentDir, name);
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.mdx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !relative(dir, file).split(sep).some((part) => part.startsWith('.')))
    .sort()
    .map((file) => {
      const raw = readFileSync(file, 'utf8');
      const match = /^---\r?\n([\s\S]*?)\r?\n---[^\S\r\n]*(?:\r?\n|$)([\s\S]*)$/.exec(raw);
      if (!match) throw new Error(`Missing frontmatter in ${file}`);
      return { data: schema.parse(parse(match[1]!)), body: match[2]! };
    });
}

export const sourcePosts = readCollection('posts', postFrontmatterSchema);
export const publishedPosts = sourcePosts.filter(({ data }) => !data.draft);
export const sourceWorks = readCollection('works', workFrontmatterSchema);

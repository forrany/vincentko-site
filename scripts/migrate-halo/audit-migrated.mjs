import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { parse } from 'yaml';

const markdown = unified().use(remarkParse);

// These exact COS object keys were verified; do not allow an entire bucket or prefix.
const verifiedCosUrls = new Set([
  '20250610133742776.png',
  '20250610142231879.png',
  '20250902112041287.png',
  '20250902112046309.png',
  '20250902112516496.png',
  '20250909165308107.png',
  '20250909165354687.png',
  '20250925144445857.png',
  '20250925165014989.png',
  '20250925170755615.png',
  '20250925170956584.png',
  '20250925171006639.png',
  '20250925171115519.png',
  '20250925171123928.png',
  'taishan.jpeg',
].map((name) => `https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/undefined${name}?imageSlim`));

function collectUrls(node, urls) {
  if (['link', 'image', 'definition'].includes(node.type)) urls.add(node.url);
  if (node.type === 'html') {
    for (const match of node.value.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
      urls.add(match[1] ?? match[2] ?? match[3]);
    }
  }
  for (const child of node.children ?? []) collectUrls(child, urls);
}

export async function auditMigratedPosts(postsDir, uploadDir) {
  const files = (await readdir(postsDir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && /\.mdx?$/.test(entry.name))
    .map((entry) => resolve(entry.parentPath, entry.name)).sort();
  const uploadRoot = await realpath(uploadDir).catch((error) => {
    if (error.code === 'ENOENT') return resolve(uploadDir);
    throw error;
  });
  const errors = [];
  const warnings = [];
  const slugs = new Map();
  const localUrls = new Set();
  const externalUrls = new Set();
  for (const file of files) {
    const label = file.slice(resolve(postsDir).length + 1);
    const source = await readFile(file, 'utf8');
    const doc = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
    let frontmatter;
    try {
      if (!doc) throw new Error('missing frontmatter');
      frontmatter = parse(doc[1]);
      if (typeof frontmatter?.slug !== 'string' || !frontmatter.slug) throw new Error('missing slug');
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
      continue;
    }
    const slug = frontmatter.slug.toLowerCase();
    if (slugs.has(slug)) errors.push(`${label}: duplicate slug "${frontmatter.slug}" in ${slugs.get(slug)}`);
    else slugs.set(slug, label);
    const urls = new Set();
    if (typeof frontmatter.cover === 'string') urls.add(frontmatter.cover);
    collectUrls(markdown.parse(source.slice(doc[0].length)), urls);
    for (const url of urls) {
      if (/undefined/i.test(url) && !verifiedCosUrls.has(url)) {
        errors.push(`${label}: malformed URL ${url}`);
      }
      if (/^https?:\/\//i.test(url)) externalUrls.add(url);
      if (!url.startsWith('/upload/')) continue;
      localUrls.add(url);
      try {
        const path = decodeURIComponent(url.slice('/upload/'.length).split(/[?#]/, 1)[0]);
        const target = await realpath(resolve(uploadRoot, path));
        if (!target.startsWith(uploadRoot + sep) || !(await stat(target)).isFile()) {
          throw new Error('not a file under the upload directory');
        }
      } catch {
        errors.push(`${label}: missing or invalid local attachment ${url}`);
      }
    }
  }
  return { ok: !errors.length, errors, warnings, count: files.length, localUrlCount: localUrls.size, externalUrlCount: externalUrls.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await auditMigratedPosts(process.argv[2] ?? 'src/content/posts', process.argv[3] ?? 'public/upload');
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

import { hash } from './session';
import { parsePost } from './post-source';

const prefix = 'src/content/posts/';
const shaPattern = /^[a-f0-9]{40}$/;
const filePattern = /^src\/content\/posts\/([^/\\\p{Cc}]+)\.md$/u;
const MAX_FILE_BYTES = 512 * 1024;
interface TreeEntry { path: string; mode: string; type: string; sha: string; size?: number }

export function isPostFile(entry: TreeEntry) {
  const name = filePattern.exec(entry.path)?.[1];
  return entry.type === 'blob' && ['100644', '100755'].includes(entry.mode)
    && shaPattern.test(entry.sha) && !!name && name !== '.' && name !== '..';
}

export async function githubPosts(repoId: number, token: string, fetcher = fetch) {
  async function github<T>(path: string): Promise<T> {
    const response = await fetcher('https://api.github.com' + path, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'vincentko-site-admin' },
    });
    if (!response.ok) throw new Error('github_unavailable');
    return response.json() as Promise<T>;
  }
  const repo = await github<{ id: number; full_name: string }>(`/repositories/${repoId}`);
  if (repo.id !== repoId || !/^[\w.-]+\/[\w.-]+$/.test(repo.full_name)
    || repo.full_name.split('/').some((segment) => segment === '.' || segment === '..')) throw new Error('invalid_repository');
  const base = `/repos/${repo.full_name}/git`;
  const tree = await github<{ tree: TreeEntry[]; truncated: boolean }>(base + '/trees/main?recursive=1');
  if (tree.truncated || !Array.isArray(tree.tree)) throw new Error('incomplete_tree');
  const files = await Promise.all(tree.tree.filter(isPostFile).map(async (entry) => ({
    ...entry, id: 'p-' + await hash(entry.path),
  })));
  const occupiedNames = tree.tree.flatMap(({ path }) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/')
    ? [path.slice(prefix.length).normalize('NFC')] : []);

  async function readSource(file: typeof files[number]) {
    if (file.size !== undefined && file.size > MAX_FILE_BYTES) return;
    const blob = await github<{ sha: string; encoding: string; size: number; content: string }>(base + '/blobs/' + file.sha);
    if (blob.sha !== file.sha || blob.encoding !== 'base64' || blob.size > MAX_FILE_BYTES
      || blob.content.length > MAX_FILE_BYTES * 1.5) throw new Error('invalid_blob');
    const bytes = Uint8Array.from(atob(blob.content), (char) => char.charCodeAt(0));
    if (bytes.length !== blob.size) throw new Error('invalid_blob');
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return;
    }
  }

  async function read(file: typeof files[number]) {
    const source = await readSource(file);
    return source === undefined ? { frontmatter: {}, body: '', readOnly: true } : parsePost(source);
  }

  async function summaries() {
    const results: (Awaited<ReturnType<typeof read>> & { file: typeof files[number] })[] = [];
    for (let index = 0; index < files.length; index += 6) {
      const batch = await Promise.all(files.slice(index, index + 6).map(async (file) => {
        let frontmatter = summaryCache.get(file.sha);
        if (!frontmatter) {
          const parsed = await read(file);
          frontmatter = { frontmatter: parsed.frontmatter, readOnly: parsed.readOnly };
          if (summaryCache.size >= 128) summaryCache.delete(summaryCache.keys().next().value!);
          summaryCache.set(file.sha, frontmatter);
        }
        return { ...frontmatter, body: '', file };
      }));
      results.push(...batch);
    }
    return results;
  }

  return { name: repo.full_name, files, occupiedNames, read, readSource, summaries };
}

const summaryCache = new Map<string, Omit<ReturnType<typeof parsePost>, 'body'>>();

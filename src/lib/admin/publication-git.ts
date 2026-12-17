import type { Job } from './publication-store';

const repository = '/repos/forrany/vincentko-site';
const encoder = new TextEncoder();
export const isSha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const contentsPath = (path: string) => '/contents/' + path.split('/').map(encodeURIComponent).join('/');
export const commitMessage = (job: Job) => `admin ${job.action} [${job.job_id}]`;

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function fingerprint(bytes: Uint8Array<ArrayBuffer>) {
  const header = encoder.encode(`blob ${bytes.length}\0`);
  const framed = new Uint8Array(header.length + bytes.length);
  framed.set(header);
  framed.set(bytes, header.length);
  const [digest, blob] = await Promise.all([crypto.subtle.digest('SHA-256', bytes), crypto.subtle.digest('SHA-1', framed)]);
  return { digest: hex(digest), blob: hex(blob) };
}

interface Content {
  type?: string; path?: string; sha?: string; encoding?: string; content?: string;
}

export function publicationGit(token: string) {
  async function call(path: string, data?: object) {
    return fetch('https://api.github.com' + repository + path, {
      method: data ? 'PUT' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(data ? 15_000 : 8000),
      headers: {
        Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json',
        'User-Agent': 'vincentko-site-admin', 'X-GitHub-Api-Version': '2022-11-28',
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data && JSON.stringify(data),
    });
  }

  async function read<T>(path: string): Promise<T> {
    const response = await call(path);
    if (!response.ok) throw new Error('github_unavailable');
    return response.json();
  }

  async function contents(path: string, ref: string) {
    const response = await call(contentsPath(path) + '?ref=' + ref);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('github_unavailable');
    return await response.json() as Content;
  }

  async function write(job: Job, bytes: Uint8Array<ArrayBuffer>) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const response = await call(contentsPath(job.path), {
      branch: 'main', message: commitMessage(job), content: btoa(binary),
      ...(job.expected_old_blob ? { sha: job.expected_old_blob } : {}),
    });
    if ([409, 422].includes(response.status)) return { status: 'failed', error: 'blob_conflict' } as const;
    if ([400, 401, 403, 404, 405].includes(response.status)) return { status: 'failed', error: 'github_rejected' } as const;
    if (!response.ok) throw new Error('write_uncertain');
    const result = await response.json() as { commit?: { sha?: string }; content?: Content };
    if (result.content?.path !== job.path || result.content.sha !== job.expected_blob || !isSha(result.commit?.sha)) {
      throw new Error('write_uncertain');
    }
    return { blob: result.content.sha!, commit: result.commit.sha };
  }

  async function locate(job: Job) {
    const query = new URLSearchParams({ sha: 'main', path: job.path, per_page: '100' });
    const history = await read<Array<{ sha: string; commit?: { message?: string } }>>('/commits?' + query);
    const match = history.find((entry) => isSha(entry.sha) && entry.commit?.message === commitMessage(job));
    if (!match) return;
    const file = await contents(job.path, match.sha);
    if (!file || file.type !== 'file' || file.path !== job.path || file.encoding !== 'base64'
      || typeof file.content !== 'string' || file.content.length > 768 * 1024) return;
    const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
    const actual = await fingerprint(bytes);
    if (actual.blob !== file.sha) return;
    if (actual.blob !== job.expected_blob || actual.digest !== job.new_digest) {
      return { status: 'failed', error: 'blob_conflict' } as const;
    }
    return { commit: match.sha, blob: actual.blob };
  }

  return { read, contents, write, locate };
}

import type { AdminConfig } from './config';
import { adminCookie, cookieValue, createSession, FLOW_COOKIE, hash, isRandomToken, randomToken, SESSION_COOKIE } from './session';

const CALLBACK = '/api/admin/auth/github/callback';
const FLOW_AGE = 600;

function problem(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function startGithub(request: Request, config: AdminConfig, now: number) {
  const state = randomToken();
  const verifier = randomToken();
  const savedBrowser = cookieValue(request, FLOW_COOKIE);
  const browser = isRandomToken(savedBrowser) ? savedBrowser : randomToken();

  const [stateHash, browserHash, challenge] = await Promise.all([hash(state), hash(browser), hash(verifier)]);
  await config.db.batch([
    config.db.prepare('DELETE FROM admin_auth_flows WHERE expires_s <= ?').bind(now),
    config.db.prepare('INSERT INTO admin_auth_flows (state_hash, browser_hash, verifier, expires_s) VALUES (?, ?, ?, ?)')
      .bind(stateHash, browserHash, verifier, now + FLOW_AGE),
  ]);

  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.origin + CALLBACK,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // GitHub App web flow uses this scope to request an expiring token.
    scope: 'offline_access',
  }).toString();
  return new Response(null, {
    status: 302,
    headers: { Location: url.href, 'Set-Cookie': adminCookie(FLOW_COOKIE, browser, FLOW_AGE) },
  });
}

export async function finishGithub(request: Request, config: AdminConfig, now: number, github = fetch) {
  const url = new URL(request.url);
  if (url.origin !== config.origin || url.pathname !== CALLBACK) return problem('invalid_callback', 403);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const browser = cookieValue(request, FLOW_COOKIE);
  if (!isRandomToken(state) || !isRandomToken(browser)) return problem('invalid_flow', 403);

  const [, consumed] = await config.db.batch<{ verifier: string }>([
    config.db.prepare('DELETE FROM admin_auth_flows WHERE expires_s <= ?').bind(now),
    config.db.prepare(`DELETE FROM admin_auth_flows WHERE state_hash = ? AND browser_hash = ?
      AND expires_s > ? RETURNING verifier`).bind(await hash(state), await hash(browser), now),
  ]);
  const verifier = consumed?.results[0]?.verifier;
  if (!verifier || !code) return problem('invalid_flow', 403);

  const response = await github('https://github.com/login/oauth/access_token', {
    method: 'POST',
    redirect: 'manual',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, code_verifier: verifier, client_id: config.clientId, client_secret: config.clientSecret,
      redirect_uri: config.origin + CALLBACK,
    }),
  });
  if (!response.ok) return problem('authorization_failed', 403);
  const token = await response.json() as { access_token?: string; expires_in?: number };
  if (typeof token.access_token !== 'string' || !token.access_token || typeof token.expires_in !== 'number'
    || !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0) return problem('authorization_failed', 403);

  const gh = (path: string) => github(`https://api.github.com${path}`, {
    redirect: 'manual',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token.access_token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'vincentko-site-admin',
    },
  });
  const identity = await gh('/user');
  if (!identity.ok) return problem('authorization_failed', 403);
  const user = await identity.json() as { id: number; login: string };
  if (user.id !== config.ownerId || typeof user.login !== 'string' || !user.login) return problem('forbidden', 403);

  for (let page = 1; ; page++) {
    const repos = await gh(`/user/installations/${config.installationId}/repositories?per_page=100&page=${page}`);
    if (!repos.ok) return problem('forbidden', 403);
    const data = await repos.json() as { repositories?: { id: number }[] };
    if (!Array.isArray(data.repositories)) return problem('forbidden', 403);
    if (data.repositories.some((repo) => repo.id === config.repoId)) break;
    if (!repos.headers.get('link')?.includes('rel="next"')) return problem('forbidden', 403);
  }

  const headers = new Headers({ Location: '/admin' });
  headers.append('Set-Cookie', await createSession(config, user, token.access_token, now + token.expires_in, now,
    cookieValue(request, SESSION_COOKIE)));
  headers.append('Set-Cookie', adminCookie(FLOW_COOKIE, '', 0));
  return new Response(null, { status: 303, headers });
}

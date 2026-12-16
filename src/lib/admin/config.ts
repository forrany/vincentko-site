import type { CommentsEnv } from '../comments-store';

export interface AdminEnv extends CommentsEnv {
  GH_CLIENT_ID?: string;
  GH_INSTALLATION_ID?: string;
  GH_OWNER_ID?: string;
  GH_REPO_ID?: string;
  ADMIN_ORIGIN?: string;
  GH_CLIENT_SECRET?: string;
  ADMIN_SESSION_SECRET?: string;
}

export function adminConfig(request: Request, env?: AdminEnv) {
  if (!env?.COMMENTS_DB || !env.GH_CLIENT_ID?.trim() || !env.GH_CLIENT_SECRET?.trim()
    || !env.ADMIN_SESSION_SECRET || new TextEncoder().encode(env.ADMIN_SESSION_SECRET).length < 32
    || !env.ADMIN_ORIGIN) return;

  const url = new URL(request.url);
  const host = request.headers.get('host');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== env.ADMIN_ORIGIN || (host && host.toLowerCase() !== url.host)
    || (url.origin !== 'https://vincentko.top' && !loopback)) return;

  const ids = [env.GH_OWNER_ID, env.GH_INSTALLATION_ID, env.GH_REPO_ID];
  if (!ids.every((id) => typeof id === 'string' && /^[1-9]\d*$/.test(id)
    && Number.isSafeInteger(Number(id)))) return;

  return {
    db: env.COMMENTS_DB,
    origin: env.ADMIN_ORIGIN,
    ownerId: Number(env.GH_OWNER_ID),
    installationId: Number(env.GH_INSTALLATION_ID),
    repoId: Number(env.GH_REPO_ID),
    clientId: env.GH_CLIENT_ID,
    clientSecret: env.GH_CLIENT_SECRET,
    sessionSecret: env.ADMIN_SESSION_SECRET,
  };
}

export type AdminConfig = NonNullable<ReturnType<typeof adminConfig>>;

export function adminEnv(locals: unknown) {
  return (locals as { runtime?: { env?: AdminEnv } }).runtime?.env;
}

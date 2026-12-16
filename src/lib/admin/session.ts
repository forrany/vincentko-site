import type { AdminConfig } from './config';

const encoder = new TextEncoder();
export const SESSION_COOKIE = '__Host-vk-admin';
export const FLOW_COOKIE = '__Host-vk-admin-flow';
export const IDLE_SECONDS = 60 * 60;
const MAX_AGE = 8 * 60 * 60;

export interface Session {
  sid_hash: string;
  github_user_id: number;
  github_login: string;
  expires_s: number;
}

export function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function randomToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function isRandomToken(value: string | null): value is string {
  return !!value && /^[\w-]{43}$/.test(value);
}

export async function hash(value: string) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

export function cookieValue(request: Request, name: string) {
  for (const part of request.headers.get('cookie')?.split(';') ?? []) {
    const entry = part.trim();
    if (entry.startsWith(`${name}=`)) return entry.slice(name.length + 1);
  }
  return null;
}

export function adminCookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

async function tokenKey(secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256',
    salt: encoder.encode('vincentko.top admin session v1'),
    info: encoder.encode('GitHub user access token'),
  }, key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function createSession(config: AdminConfig, user: { id: number; login: string },
  token: string, tokenExpires: number, now: number, previous: string | null) {
  const expires = Math.min(tokenExpires, now + MAX_AGE);
  const sid = randomToken();
  const sidHash = await hash(sid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: encoder.encode(`${sidHash}:${user.id}`),
  }, await tokenKey(config.sessionSecret), encoder.encode(token));

  const { db } = config;
  await db.batch([
    db.prepare('DELETE FROM admin_sessions WHERE expires_s <= ? OR last_seen_s <= ? OR sid_hash = ?')
      .bind(now, now - IDLE_SECONDS, isRandomToken(previous) ? await hash(previous) : null),
    db.prepare(`INSERT INTO admin_sessions (sid_hash, github_user_id, github_login, token_cipher, iv, last_seen_s, expires_s)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(sidHash, user.id, user.login, base64url(new Uint8Array(ciphertext)), base64url(iv), now, expires),
  ]);
  return adminCookie(SESSION_COOKIE, sid, expires - now);
}

export async function readSession(request: Request, config: AdminConfig, now: number, touch = false) {
  const sid = cookieValue(request, SESSION_COOKIE);
  if (!isRandomToken(sid)) return null;
  const condition = 'sid_hash = ? AND github_user_id = ? AND expires_s > ? AND last_seen_s > ?';
  const columns = 'sid_hash, github_user_id, github_login, expires_s';
  const values = [await hash(sid), config.ownerId, now, now - IDLE_SECONDS];
  if (touch) {
    return config.db.prepare(`UPDATE admin_sessions SET last_seen_s = MAX(last_seen_s, ?) WHERE ${condition} RETURNING ${columns}`)
      .bind(now, ...values).first<Session>();
  }
  return config.db.prepare(`SELECT ${columns} FROM admin_sessions WHERE ${condition}`).bind(...values).first<Session>();
}

export async function githubToken(config: AdminConfig, session: Session) {
  const row = await config.db.prepare('SELECT token_cipher, iv FROM admin_sessions WHERE sid_hash = ? AND github_user_id = ?')
    .bind(session.sid_hash, config.ownerId).first<{ token_cipher: string; iv: string }>();
  if (!row) throw new Error('session_expired');
  const decode = (value: string) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (char) => char.charCodeAt(0));
  const decrypted = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: decode(row.iv), additionalData: encoder.encode(`${session.sid_hash}:${config.ownerId}`),
  }, await tokenKey(config.sessionSecret), decode(row.token_cipher));
  return new TextDecoder().decode(decrypted);
}

export async function csrfToken(config: AdminConfig, session: Session) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(config.sessionSecret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`admin csrf v1:${session.sid_hash}`));
  return base64url(new Uint8Array(mac));
}

export async function validCsrf(request: Request, config: AdminConfig, session: Session) {
  const supplied = request.headers.get('X-CSRF-Token');
  if (request.headers.get('origin') !== config.origin || !isRandomToken(supplied)) return false;
  const expected = await csrfToken(config, session);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

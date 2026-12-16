const COOKIE = 'vc_comment_pass';
export const COMMENT_PASS_MAX_AGE = 30 * 24 * 60 * 60;
const encoder = new TextEncoder();
const label = 'vincentko:comments:turnstile-pass:v1';

interface PassEnv {
  COMMENTS_PASS_SECRET?: string;
  COMMENTS_HMAC_SECRET?: string;
}

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value: string) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

async function signingKey(env: PassEnv) {
  const secret = env.COMMENTS_PASS_SECRET || env.COMMENTS_HMAC_SECRET;
  if (!secret) return;
  const inputKey = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: encoder.encode('vincentko:comments'),
    info: encoder.encode(label),
  }, inputKey, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}

const message = (expires: string, nonce: string) => encoder.encode(`v1|${expires}|${nonce}`);

export async function issueCommentPass(env: PassEnv, now: number) {
  const key = await signingKey(env);
  if (!key) return;
  const expires = String(now + COMMENT_PASS_MAX_AGE);
  const nonce = encode(crypto.getRandomValues(new Uint8Array(16)));
  const signature = encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, message(expires, nonce))));
  return `${COOKIE}=v1.${expires}.${nonce}.${signature}; Path=/; Max-Age=${COMMENT_PASS_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

export async function hasCommentPass(env: PassEnv, request: Request, now: number) {
  const cookies = request.headers.get('cookie')?.split(';').map((part) => part.trim()) ?? [];
  const matches = cookies.filter((part) => part.startsWith(`${COOKIE}=`));
  if (matches.length !== 1) return false;
  const match = /^v1\.(\d{1,11})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(matches[0]!.slice(COOKIE.length + 1));
  if (!match) return false;
  const [, expiry = '', nonce = '', signature = ''] = match;
  const expires = Number(expiry);
  if (expires <= now || expires > now + COMMENT_PASS_MAX_AGE) return false;
  const key = await signingKey(env);
  if (!key) return false;
  const signatureBytes = decode(signature);
  if (encode(signatureBytes) !== signature || encode(decode(nonce)) !== nonce) return false;
  return crypto.subtle.verify('HMAC', key, signatureBytes, message(expiry, nonce));
}

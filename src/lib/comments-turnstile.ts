import type { CommentsEnv } from './comments-store';

const ACTION = 'comment_submit';
const TEST_SECRET = '1x0000000000000000000000000000000AA';

export function turnstileMode(env: CommentsEnv, hostname: string) {
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const preview = hostname.endsWith('.vincentko-site.pages.dev');
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return;
  if (local || preview) {
    if (env.COMMENTS_TURNSTILE_TEST === '1' && secret === TEST_SECRET) return { secret, test: true, local };
    return;
  }
  if (hostname === 'vincentko.top' && secret !== TEST_SECRET) return { secret, test: false, local };
}

export async function verifyTurnstile(secret: string, test: boolean, token: string, ip: string, idempotencyKey: string) {
  // The browser request key and proof identify retries of this specific verification.
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token, remoteip: ip, idempotency_key: idempotencyKey }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Turnstile unavailable');
  const result: { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[] } = await response.json();
  if (typeof result.success !== 'boolean' ||
    result['error-codes']?.some((code) => ['internal-error', 'invalid-input-secret', 'missing-input-secret'].includes(code))) {
    throw new Error('Turnstile unavailable');
  }
  return result.success === true && (test
    ? result.hostname === 'example.com'
    : result.hostname === 'vincentko.top' && result.action === ACTION);
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { turnstileMode, verifyTurnstile } from '../src/lib/comments-turnstile';

const testSecret = '1x0000000000000000000000000000000AA';
const production = { TURNSTILE_SECRET_KEY: 'production-secret' };
const testing = { COMMENTS_TURNSTILE_TEST: '1', TURNSTILE_SECRET_KEY: testSecret };
const idempotencyKey = '12345678-1234-4234-8234-123456781234';

afterEach(() => vi.unstubAllGlobals());

describe('comments Turnstile', () => {
  it('fails closed and isolates test credentials to local and preview hosts', () => {
    expect(turnstileMode({}, 'vincentko.top')).toBeUndefined();
    expect(turnstileMode(testing, 'vincentko.top')).toBeUndefined();
    expect(turnstileMode(testing, 'vincentko-site.pages.dev')).toBeUndefined();
    expect(turnstileMode(testing, '127.0.0.1')?.test).toBe(true);
    expect(turnstileMode(testing, 'example.vincentko-site.pages.dev')?.test).toBe(true);
    expect(turnstileMode(production, 'vincentko.top')?.test).toBe(false);
  });

  it.each([
    [{ success: true, hostname: 'vincentko.top', action: 'comment_submit' }, true],
    [{ success: true, hostname: 'vincentko.top.invalid', action: 'comment_submit' }, false],
    [{ success: true, hostname: 'vincentko.top', action: 'another_action' }, false],
    [{ success: false, hostname: 'vincentko.top', action: 'comment_submit' }, false],
  ])('validates production claims %j', async (claims, valid) => {
    const fetch = vi.fn(async () => Response.json(claims));
    vi.stubGlobal('fetch', fetch);
    expect(await verifyTurnstile('secret', false, 'token', '192.0.2.1', idempotencyKey)).toBe(valid);
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: new URLSearchParams({ secret: 'secret', response: 'token', remoteip: '192.0.2.1', idempotency_key: idempotencyKey }),
    }));
  });

  it('reports verifier misconfiguration as an unavailable service', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ success: false, 'error-codes': ['invalid-input-secret'] }));
    await expect(verifyTurnstile('secret', false, 'token', '192.0.2.1', idempotencyKey)).rejects.toThrow('Turnstile unavailable');
  });
});

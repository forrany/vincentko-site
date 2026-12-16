import { describe, expect, it } from 'vitest';
import { COMMENT_PASS_MAX_AGE, hasCommentPass, issueCommentPass } from '../src/lib/comments-pass';

const now = 1_800_000_000;
const env = { COMMENTS_PASS_SECRET: 'unit-test-pass-secret', COMMENTS_HMAC_SECRET: 'unit-test-guard-secret' };
const request = (cookie = '') => new Request('https://vincentko.top/api/comments/session', { headers: { cookie } });

describe('comment verification pass', () => {
  it('issues a random, host-only HTTP-only cookie that lasts exactly 30 days', async () => {
    const issued = (await issueCommentPass(env, now))!;
    const cookie = issued.split(';')[0]!;
    expect(issued).toContain('; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax');
    expect(issued).not.toContain('Domain=');
    expect(cookie).toMatch(/^vc_comment_pass=v1\.1802592000\.[\w-]{22}\.[\w-]{43}$/);
    expect(await issueCommentPass(env, now)).not.toBe(issued);
    expect(await hasCommentPass(env, request(cookie), now + COMMENT_PASS_MAX_AGE - 1)).toBe(true);
    expect(await hasCommentPass(env, request(cookie), now + COMMENT_PASS_MAX_AGE)).toBe(false);
  });

  it('rejects a changed expiry, malformed values, and ambiguous duplicate cookies', async () => {
    const cookie = (await issueCommentPass(env, now))!.split(';')[0]!;
    for (const candidate of [
      '', 'vc_comment_pass=broken', cookie.replace('1802592000', '1802591999'),
      cookie.replace(/\.[\w-]+$/, '.' + 'A'.repeat(43)),
      `${cookie}; ${cookie}`,
    ]) {
      expect(await hasCommentPass(env, request(candidate), now)).toBe(false);
    }
  });

  it('rotates independently of the D1 guard key when configured, with a separated fallback', async () => {
    const cookie = (await issueCommentPass(env, now))!.split(';')[0]!;
    const fallback = { COMMENTS_HMAC_SECRET: env.COMMENTS_HMAC_SECRET };
    const fallbackCookie = (await issueCommentPass(fallback, now))!.split(';')[0]!;
    expect(await hasCommentPass({ ...env, COMMENTS_HMAC_SECRET: 'rotated' }, request(cookie), now)).toBe(true);
    expect(await hasCommentPass({ ...env, COMMENTS_PASS_SECRET: 'rotated' }, request(cookie), now)).toBe(false);
    expect(await hasCommentPass(fallback, request(cookie), now)).toBe(false);
    expect(await hasCommentPass(fallback, request(fallbackCookie), now)).toBe(true);
    expect(await hasCommentPass({}, request(cookie), now)).toBe(false);
  });
});

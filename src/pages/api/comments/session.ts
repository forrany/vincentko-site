import type { APIRoute } from 'astro';
import { json, nowSeconds, problem } from '../../../lib/comments-http';
import { hasCommentPass } from '../../../lib/comments-pass';
import type { CommentsEnv } from '../../../lib/comments-store';

export const prerender = false;

export const GET: APIRoute = async ({ locals, request }) => {
  const { env } = (locals as { runtime?: { env?: CommentsEnv } }).runtime ?? {};
  try {
    const verified = await hasCommentPass(env ?? {}, request, nowSeconds());
    return json({ turnstileRequired: !verified });
  } catch {
    return problem('verification_unavailable', 503);
  }
};

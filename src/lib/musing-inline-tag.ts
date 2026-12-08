/** Shared by Markdown rendering and the browser's HTML allowlist. */
export const INLINE_TAG_CLASS = 'musing-inline-tag';
export const INLINE_TAG_TOKEN = String.raw`[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*`;
export const INLINE_TAG_FORMAT = new RegExp(`^${INLINE_TAG_TOKEN}$`, 'u');

export function isInlineTag(value: string): boolean {
  return INLINE_TAG_FORMAT.test(value)
    && /\p{L}/u.test(value)
    && !/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value);
}

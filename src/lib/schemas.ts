import { z } from 'zod';

/** ASCII URL slug for works. */
export const slugSchema = z
  .string()
  .regex(
    /^[a-zA-Z0-9._-]+$/,
    'slug 只能包含字母、数字、点(.)、下划线(_)和连字符(-)，不能包含斜杠或空格'
  );

/** Keep raw Halo slugs, including Chinese characters, as one safe path segment. */
const postSlugSchema = z
  .string()
  .regex(/^[\p{L}\p{M}\p{N}._-]+$/u, '文章 slug 不得包含路径分隔符或空格')
  .refine((slug) => slug !== '.' && slug !== '..', '文章 slug 不得是 . 或 ..');

/** Accepts absolute http(s) URLs, mailto: links, or site-relative paths. */
const linkTargetSchema = z
  .string()
  .min(1)
  .refine(
    (value) => /^(https?:\/\/|mailto:|\/)/.test(value),
    '链接必须是 http(s)、mailto: 或站内绝对路径（以 / 开头）'
  );

/** A date that may arrive from YAML/MDX frontmatter either as `Date` or as an ISO string. */
const frontmatterDateSchema = z.coerce.date();

/** `src/content/posts/**` —— 长文（`/archives/<slug>`）。 */
export const postFrontmatterSchema = z.object({
  title: z.string().min(1),
  slug: postSlugSchema,
  publishedAt: frontmatterDateSchema,
  updatedAt: frontmatterDateSchema.optional(),
  summary: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)).default([]),
  category: z.string().min(1).optional(),
  cover: z.string().min(1).optional(),
  lang: z.enum(['zh', 'en']).default('zh'),
  draft: z.boolean().default(false),
  relatedWork: z.string().min(1).optional(),
});

/** `src/content/works/**` —— 作品卡片（`/works/<slug>`）。 */
export const workLinkSchema = z.object({
  label: z.string().min(1),
  url: linkTargetSchema,
  primary: z.boolean().optional(),
});

export const workFrontmatterSchema = z.object({
  title: z.string().min(1),
  slug: slugSchema,
  tagline: z.string().min(1),
  group: z.enum(['product-fde', 'open-source']),
  /**
   * Splits the `product-fde` group for the /works filter: an independent product
   * (default) or a closed-source FDE commercial delivery. Ignored for open source.
   */
  kind: z.enum(['product', 'fde']).optional(),
  statusBadge: z.string().min(1),
  featured: z.boolean(),
  featuredOrder: z.number().int(),
  cover: z.string().min(1).optional(),
  links: z.array(workLinkSchema),
  techStack: z.array(z.string().min(1)),
  publishedAt: frontmatterDateSchema,
});

export type PostFrontmatter = z.infer<typeof postFrontmatterSchema>;
export type WorkFrontmatter = z.infer<typeof workFrontmatterSchema>;
export type WorkLink = z.infer<typeof workLinkSchema>;

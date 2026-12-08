import { describe, it, expect } from 'vitest';
import { postFrontmatterSchema, workFrontmatterSchema } from '../src/lib/schemas';

describe('content schemas', () => {
  describe('postFrontmatterSchema', () => {
    it('defaults post lang to zh, draft to false and tags to []', () => {
      const parsed = postFrontmatterSchema.parse({
        title: 'Waffo 支付复盘',
        slug: 'waffo-payment-retro',
        publishedAt: '2026-12-08',
      });

      expect(parsed.lang).toBe('zh');
      expect(parsed.draft).toBe(false);
      expect(parsed.tags).toEqual([]);
      expect(parsed.publishedAt).toBeInstanceOf(Date);
    });

    it('keeps every optional field when provided', () => {
      const parsed = postFrontmatterSchema.parse({
        title: 'My Halo Migration Notes',
        slug: 'halo-migration.en',
        publishedAt: '2026-12-01',
        updatedAt: '2026-12-05',
        summary: 'How 300 Halo posts were moved without breaking a single URL.',
        tags: ['astro', 'migration'],
        category: '工程实践',
        cover: 'https://pic.example.com/cover.jpeg',
        lang: 'en',
        draft: true,
        relatedWork: 'weaver',
      });

      expect(parsed.updatedAt).toBeInstanceOf(Date);
      expect(parsed.summary).toBe(
        'How 300 Halo posts were moved without breaking a single URL.'
      );
      expect(parsed.tags).toEqual(['astro', 'migration']);
      expect(parsed.category).toBe('工程实践');
      expect(parsed.cover).toBe('https://pic.example.com/cover.jpeg');
      expect(parsed.lang).toBe('en');
      expect(parsed.draft).toBe(true);
      expect(parsed.relatedWork).toBe('weaver');
    });

    it('rejects post slug containing slashes or whitespace', () => {
      const base = { title: 'Bad Slug', publishedAt: '2026-12-08' };

      expect(() =>
        postFrontmatterSchema.parse({ ...base, slug: 'archives/bad slug' })
      ).toThrow();
      expect(() => postFrontmatterSchema.parse({ ...base, slug: 'bad slug' })).toThrow();
      expect(() => postFrontmatterSchema.parse({ ...base, slug: 'archives/nested' })).toThrow();
      expect(() => postFrontmatterSchema.parse({ ...base, slug: '' })).toThrow();
    });

    it('accepts CMS slugs made of letters, digits, dots, underscores and dashes', () => {
      const parsed = postFrontmatterSchema.parse({
        title: 'Legacy Slug',
        slug: '_legacy-post.v2-final',
        publishedAt: '2026-12-08',
      });

      expect(parsed.slug).toBe('_legacy-post.v2-final');
    });

    it('requires title, slug and publishedAt', () => {
      expect(() => postFrontmatterSchema.parse({ slug: 'no-title', publishedAt: '2026-12-08' })).toThrow();
      expect(() => postFrontmatterSchema.parse({ title: 'No Slug', publishedAt: '2026-12-08' })).toThrow();
      expect(() =>
        postFrontmatterSchema.parse({ title: 'No Date', slug: 'no-date' })
      ).toThrow();
    });

    it('rejects an unsupported lang', () => {
      expect(() =>
        postFrontmatterSchema.parse({
          title: '日本語',
          slug: 'jp',
          publishedAt: '2026-12-08',
          lang: 'ja',
        })
      ).toThrow();
    });
  });

  describe('workFrontmatterSchema', () => {
    const weaver = {
      title: 'Weaver',
      slug: 'weaver',
      tagline: 'Chrome 新标签页工作空间',
      group: 'product-fde' as const,
      statusBadge: 'Chrome 扩展 · 已上架',
      featured: true,
      featuredOrder: 1,
      links: [{ label: '官网', url: 'https://weavertab.work', primary: true }],
      techStack: ['TypeScript', 'Chrome Extension', 'Supabase'],
      publishedAt: '2026-11-18',
    };

    it('validates featured work card schema with group and links', () => {
      const parsed = workFrontmatterSchema.parse(weaver);

      expect(parsed.featuredOrder).toBe(1);
      expect(parsed.group).toBe('product-fde');
      expect(parsed.featured).toBe(true);
      expect(parsed.links).toEqual([
        { label: '官网', url: 'https://weavertab.work', primary: true },
      ]);
      expect(parsed.techStack).toEqual(['TypeScript', 'Chrome Extension', 'Supabase']);
      expect(parsed.publishedAt).toBeInstanceOf(Date);
    });

    it('supports the open-source group and optional cover', () => {
      const parsed = workFrontmatterSchema.parse({
        ...weaver,
        slug: 'awesome-ollama-server',
        group: 'open-source',
        featured: false,
        featuredOrder: 12,
        cover: '/works/awesome-ollama-server/cover.webp',
        links: [{ label: 'GitHub', url: 'https://github.com/forrany/awesome-ollama-server' }],
      });

      expect(parsed.group).toBe('open-source');
      expect(parsed.cover).toBe('/works/awesome-ollama-server/cover.webp');
      expect(parsed.links[0]?.primary).toBeUndefined();
    });

    it('rejects an unknown group', () => {
      expect(() =>
        workFrontmatterSchema.parse({ ...weaver, group: 'closed-source' })
      ).toThrow();
    });

    it('requires tagline, statusBadge, links, techStack and publishedAt', () => {
      const without = (key: keyof typeof weaver) => {
        const copy: Record<string, unknown> = { ...weaver };
        delete copy[key];
        return copy;
      };

      for (const key of [
        'title',
        'slug',
        'tagline',
        'group',
        'statusBadge',
        'featured',
        'featuredOrder',
        'links',
        'techStack',
        'publishedAt',
      ] as const) {
        expect(() => workFrontmatterSchema.parse(without(key))).toThrow();
      }
    });

    it('rejects a link without label or url', () => {
      expect(() =>
        workFrontmatterSchema.parse({
          ...weaver,
          links: [{ label: '官网' }],
        })
      ).toThrow();
      expect(() =>
        workFrontmatterSchema.parse({
          ...weaver,
          links: [{ url: 'https://weavertab.work' }],
        })
      ).toThrow();
    });
  });
});

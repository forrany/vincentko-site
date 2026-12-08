import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { postFrontmatterSchema } from '../src/lib/schemas';
import { parseHaloExportRows } from '../scripts/migrate-halo/parser.mjs';
import { auditMigratedPosts } from '../scripts/migrate-halo/audit-migrated.mjs';

const row = (kind: string, name: string, spec: object, status?: object) => ({
  name: `/registry/content.halo.run/${kind.toLowerCase() === 'category' ? 'categories' : kind.toLowerCase() + 's'}/${name}`,
  data: { metadata: { name }, spec, status },
});
const spec = {
  visible: 'PUBLIC', publish: true, slug: 'Linux-Swap-Sapce.js',
  title: '中文标题', publishTime: '2026-08-26T00:00:00Z',
  releaseSnapshot: 'released', cover: '/upload/封面.jpg', tags: ['tag'], categories: ['cat', 'cat-2'],
  baseSnapshot: 'released',
};
const status = { phase: 'PUBLISHED', excerpt: '中文摘要', lastModifyTime: '2026-08-27T00:00:00Z' };
const snapshot = (rawPatch: string, rawType = 'MARKDOWN') => row('Snapshot', 'released', { rawPatch, rawType });
const terms = [
  row('Tag', 'tag', { displayName: '标签' }),
  row('Category', 'cat', { displayName: '分类' }),
  row('Category', 'cat-2', { displayName: '第二分类' }),
];

describe('Halo migration', () => {
  it('fails closed for ineligible posts even if they have no snapshot', () => {
    const variants = [
      ['PRIVATE', { visible: 'PRIVATE' }], ['INTERNAL', { visible: 'INTERNAL' }],
      ['unpublished', { publish: false }], ['unpublished', { publish: 'true' }],
      ['deleted', { deleted: true }], ['not-public', { visible: undefined }],
    ] as const;
    const result = parseHaloExportRows(variants.map(([_, change], i) => row('Post', String(i), { ...spec, ...change }, status)));
    expect(result.exported).toEqual([]);
    expect(result.skipped.map((item: { reason: string }) => item.reason)).toEqual(variants.map(([reason]) => reason));
  });

  it('preserves UTF-8, exact slug, released Markdown, taxonomy, dates, summary and cover', () => {
    const body = '你好，世界！\n\n原样保留。\n';
    const { exported } = parseHaloExportRows([
      row('Post', 'post', { ...spec, headSnapshot: 'draft' }, status),
      row('Snapshot', 'draft', { raw: 'NEVER EXPORT', rawType: 'MARKDOWN' }),
      snapshot(body), ...terms,
    ]);
    expect(exported).toHaveLength(1);
    expect(exported[0]).toMatchObject({
      filename: 'Linux-Swap-Sapce.js.md', body, categories: ['分类', '第二分类'],
      frontmatter: { title: '中文标题', slug: spec.slug, publishedAt: spec.publishTime, updatedAt: status.lastModifyTime,
        summary: '中文摘要', category: '分类', tags: ['标签'], cover: '/upload/封面.jpg' },
    });
    postFrontmatterSchema.parse(exported[0]?.frontmatter);
  });

  it('converts rich text to Markdown without executable HTML', () => {
    const { exported: [post] } = parseHaloExportRows([
      row('Post', 'post', spec, status), ...terms,
      snapshot('<h2>你好</h2><pre><code class="language-js">let a = 1;</code></pre><a href="/archives/test">链接</a><img src="/upload/x.png" alt="图片" onerror="alert(1)"><script>alert(1)</script>', 'hTmL'),
    ]);
    if (!post) throw new Error("Expected a migrated post");
    expect(post.filename).toMatch(/\.md$/);
    for (const fragment of ['## 你好', '```js\nlet a = 1;\n```', '[链接](/archives/test)', '![图片](/upload/x.png)']) {
      expect(post.body).toContain(fragment);
    }
    expect(post.body).not.toContain('alert');
    postFrontmatterSchema.parse(post.frontmatter);
  });

  it('applies the released delta to the base, not to the previous draft in the history chain', () => {
    const patch = (type: string, position: number, source: string[], target: string[]) => ({
      type, source: { position, lines: source }, target: { position, lines: target },
    });
    const { exported } = parseHaloExportRows([
      row('Post', 'post', { ...spec, baseSnapshot: 'base', headSnapshot: 'draft' }, status), ...terms,
      row('Snapshot', 'base', { rawType: 'markdown', rawPatch: '草稿\n保持\n旧行\n' }),
      row('Snapshot', 'middle', {
        parentSnapshotName: 'base', rawPatch: JSON.stringify([patch('CHANGE', 0, ['草稿'], ['发布'])]),
      }),
      row('Snapshot', 'released', {
        parentSnapshotName: 'middle', rawType: 'markdown',
        rawPatch: JSON.stringify([patch('CHANGE', 0, ['草稿'], ['发布', '新增']), patch('DELETE', 2, ['旧行'], [])]),
      }),
    ]);
    expect(exported[0]?.body).toBe('发布\n新增\n保持\n');
  });

  it('preserves canonical Unicode slugs without accepting unsafe path segments', () => {
    const { exported } = parseHaloExportRows([
      row('Post', 'post', { ...spec, slug: 'generator异步原理' }, status), snapshot('正文'), ...terms,
    ]);
    expect(exported[0]?.filename).toBe('generator异步原理.md');
    expect(postFrontmatterSchema.parse(exported[0]?.frontmatter).slug).toBe('generator异步原理');
    for (const slug of ['.', '..', '路径/注入', '路径%2F注入', '包含 空白']) {
      expect(postFrontmatterSchema.safeParse({ ...exported[0]?.frontmatter, slug }).success).toBe(false);
    }
  });

  it('accepts only exact verified COS URLs containing undefined', async () => {
    const root = mkdtempSync(join(tmpdir(), 'halo-cos-test-'));
    const verified = 'https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/undefinedtaishan.jpeg?imageSlim';
    const unverified = [
      verified.replace('?imageSlim', ''),
      verified.replace('taishan.jpeg', 'unknown.jpeg'),
      verified.replace('https://', 'http://'),
    ];
    try {
      writeFileSync(join(root, 'post.md'), [
        '---', 'slug: test-cos', `cover: ${verified}`, '---', '',
        ...unverified.map((url) => `![unverified](${url})`),
      ].join('\n'));
      const audit = await auditMigratedPosts(root, join(root, 'upload'));
      expect(audit.errors).toEqual(unverified.map((url) => `post.md: malformed URL ${url}`));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports duplicate slugs, malformed links and missing uploads but ignores code', async () => {
    const root = mkdtempSync(join(tmpdir(), 'halo-test-'));
    const posts = join(root, 'posts');
    const uploads = join(root, 'upload');
    try {
      mkdirSync(posts);
      mkdirSync(uploads);
      writeFileSync(join(uploads, '你好.png'), '');
      writeFileSync(join(posts, 'one.md'), '---\nslug: same\ncover: https://example.com/undefinedtaishan.jpeg\n---\n![found](/upload/%E4%BD%A0%E5%A5%BD.png)\n![missing](/upload/missing.png)\n\n```\n![code](/upload/code.png)\n```\n');
      writeFileSync(join(posts, 'two.md'), '---\nslug: same\n---\n');
      const audit = await auditMigratedPosts(posts, uploads);
      expect(audit).toMatchObject({ ok: false, count: 2 });
      expect(audit.errors).toHaveLength(3);
      for (const match of [/duplicate slug.*same/i, /undefinedtaishan\.jpeg/, /\/upload\/missing\.png/]) {
        expect(audit.errors.some((error: string) => match.test(error))).toBe(true);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

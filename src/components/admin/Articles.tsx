import { useEffect, useRef, useState } from 'preact/hooks';
import type { Draft } from '../../lib/admin/post-drafts';
import { fields, shanghaiDate, shanghaiDisplay, type Frontmatter } from '../../lib/admin/post-input';

const API = '/api/admin';
const labels = {
  title: '标题', slug: '别名（slug）', publishedAt: '发布时间', updatedAt: '文章更新时间',
  summary: '摘要', tags: '标签（逗号分隔）', category: '分类', cover: '封面地址',
  lang: '语言', relatedWork: '关联作品',
};
const messages: Record<string, string> = {
  unauthorized: '登录已过期，请在新标签页登录后重试。',
  invalid_draft: '草稿字段或正文超出限制，请检查类型、别名和封面地址。',
  slug_conflict: '该别名已被文章、草稿或文件占用。',
  slug_locked: '已有文章的别名已锁定。',
  request_too_large: '草稿超过请求大小限制。',
  draft_not_found: '该草稿已删除。',
  post_read_only: '源文件的 frontmatter 无法安全解析。',
};
type Work = { slug: string; title: string };
type DraftText = { frontmatter: Frontmatter; body: string };
type Detail = DraftText & { id: string; path: string | null; blobSha: string | null; readOnly: boolean; draft: Draft | null };
type Item = { id: string; title?: string; slug?: string; path: string | null; blobSha: string | null;
  onlineDraft: boolean | null; hasDraftChanges: boolean; revision: number | null; draftUpdatedAt: number | null;
  summary?: string; tags?: string[]; category?: string; publishedAt?: string; updatedAt?: string; readOnly: boolean };
type Page = { items: Item[]; page: number; total: number; works: Work[] };

class AdminError extends Error {
  constructor(readonly data: { error?: string; current?: Draft }) {
    super(messages[data.error ?? ''] ?? '操作失败，请重试。');
  }
}

async function request<T>(csrf: string, path: string, method = 'GET', data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(API + path, {
    method, signal, headers: data ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const parsed = await response.json();
  if (!response.ok) throw new AdminError(parsed);
  return parsed as T;
}

const errorText = (error: unknown) => error instanceof AdminError ? error.message : '操作失败，请重试。';
const stamp = (seconds: number) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
}).format(seconds * 1000);
const blank: Detail = { id: '', path: null, blobSha: null, readOnly: false, frontmatter: {}, body: '', draft: null };
const payload = ({ frontmatter, body }: DraftText) => ({ frontmatter, body });

export default function Articles({ csrf, leave }: { csrf: string; leave: { current: () => boolean } }) {
  const [page, setPage] = useState<Page>();
  const [number, setNumber] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef<AbortController>();

  useEffect(() => {
    if (detail) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(number), q: query });
    void request<Page>(csrf, '/posts?' + params, 'GET', undefined, controller.signal).then((result) => {
      if (!controller.signal.aborted) setPage(result);
    }).catch((error) => {
      if (!controller.signal.aborted) setError(errorText(error));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [csrf, number, query, detail, refresh]);

  useEffect(() => () => pending.current?.abort(), []);

  async function open(id: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setLoading(true);
    try {
      const selected = await request<Detail>(csrf, '/posts/' + id, 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) setDetail(selected);
    } catch (error) {
      if (!controller.signal.aborted) setError(errorText(error));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  if (detail) return <Editor key={detail.id} csrf={csrf} detail={detail} works={page?.works ?? []} leave={leave}
    close={() => setDetail(undefined)} />;

  return <section aria-label="文章列表" aria-busy={loading}>
    <div class="admin-toolbar">
      <form class="admin-filter" onSubmit={(event) => { event.preventDefault(); setNumber(1); setQuery(search); setRefresh(refresh + 1); }}>
        <label for="post-search">搜索文章</label>
        <input id="post-search" type="search" value={search} maxLength={200} onInput={(event) => setSearch(event.currentTarget.value)} />
        <button class="admin-action">搜索</button>
      </form>
      <button class="admin-action admin-primary" type="button" onClick={() => { pending.current?.abort(); setLoading(false); setDetail(blank); }}>新建文章</button>
    </div>
    {error && <p class="admin-feedback" role="alert">{error} <button class="admin-action" onClick={() => setRefresh(refresh + 1)}>重试</button></p>}
    {loading && <p role="status">正在加载文章…</p>}
    {!loading && !error && page?.items.length === 0 && <p class="admin-empty">没有符合条件的文章。</p>}
    <ul class="admin-comments">
      {page?.items.map((item) => <li key={item.id} class="admin-sheet admin-post-item">
        <div>
          <strong>{item.title || item.slug || item.path || '未命名草稿'}</strong>
          <p class="admin-meta"><span>{item.onlineDraft === false ? '已上线' : item.onlineDraft ? 'Git 中的草稿' : '未上线'}</span>
            {item.hasDraftChanges && <span>未发布改动 · r{item.revision}</span>}
            {item.readOnly && <span>只读</span>}
            {item.blobSha && <span title={item.blobSha}>Git {item.blobSha.slice(0, 8)}</span>}
            {item.slug && <span>{item.slug}</span>}
            {item.publishedAt && <span>发布 {shanghaiDisplay(item.publishedAt).replace('T', ' ')}</span>}
            {item.draftUpdatedAt && <span>草稿 {stamp(item.draftUpdatedAt)}</span>}
            {item.category && <span>{item.category}</span>}
            {Array.isArray(item.tags) && <span>{item.tags.join('、')}</span>}
          </p>
          {item.summary && <p class="admin-post-summary">{item.summary}</p>}
        </div>
        <button class="admin-action" disabled={loading} onClick={() => void open(item.id)}>{item.readOnly ? '查看' : '编辑'}</button>
      </li>)}
    </ul>
    {page && page.total > 20 && <div class="admin-actions admin-more">
      <button class="admin-action" disabled={loading || number <= 1} onClick={() => setNumber(number - 1)}>上一页</button>
      <span>第 {page.page} / {Math.ceil(page.total / 20)} 页</span>
      <button class="admin-action" disabled={loading || number * 20 >= page.total} onClick={() => setNumber(number + 1)}>下一页</button>
    </div>}
  </section>;
}

function Editor({ csrf, detail, works, close, leave }: {
  csrf: string; detail: Detail; works: Work[]; close: () => void; leave: { current: () => boolean };
}) {
  const [saved, setSaved] = useState(detail.draft);
  const [text, setText] = useState(() => payload(detail.draft ?? detail));
  const [confirmed, setConfirmed] = useState(() => JSON.stringify(text));
  const dirty = JSON.stringify(text) !== confirmed;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<Draft>();
  const [preview, setPreview] = useState(false);
  const [html, setHtml] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [tagsVersion, setTagsVersion] = useState(0);
  const mounted = useRef(true);
  const busy = useRef(false);
  const locked = !!(saved?.path || (!saved && detail.path));
  const readOnly = detail.readOnly && !saved;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; leave.current = () => true; };
  }, [leave]);

  useEffect(() => {
    leave.current = () => !(dirty || saving || busy.current) || window.confirm('有尚未确认保存的改动，确定离开？');
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving, leave]);

  async function save(copy = false) {
    if (busy.current || readOnly) return;
    busy.current = true;
    setSaving(true);
    setError('');
    const draft = copy ? null : saved;
    let submitted = text;
    if (copy) {
      const { slug: _slug, draft: _draft, ...frontmatter } = text.frontmatter;
      submitted = { ...text, frontmatter };
    }
    try {
      const result = await request<Draft>(csrf, draft ? '/drafts/' + draft.id : '/drafts',
        draft ? 'PUT' : 'POST', {
          ...submitted,
          ...(draft ? { revision: draft.revision } : !copy && detail.blobSha ? { postId: detail.id } : {}),
        });
      if (!mounted.current) return;
      setSaved(result);
      setConflict(undefined);
      const serverText = payload(result);
      setConfirmed(JSON.stringify(serverText));
      setText((latest) => {
        if (JSON.stringify(latest) === JSON.stringify(text)) return serverText;
        if (!copy) return latest;
        const { slug: _slug, draft: _draft, ...frontmatter } = latest.frontmatter;
        return { ...latest, frontmatter };
      });
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof AdminError && error.data.current) setConflict(error.data.current);
      else setError(errorText(error));
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  useEffect(() => {
    if (!dirty || saving || conflict || error || readOnly) return;
    const timer = window.setTimeout(() => { void save(); }, 1000);
    return () => window.clearTimeout(timer);
  }, [text, dirty, saving, conflict, error, readOnly]);

  useEffect(() => {
    if (!preview) return;
    const controller = new AbortController();
    setHtml('');
    setPreviewError('');
    void request<{ html: string }>(csrf, '/preview', 'POST', { body: text.body }, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setHtml(result.html); })
      .catch((error) => { if (!controller.signal.aborted) setPreviewError(errorText(error)); });
    return () => controller.abort();
  }, [preview, csrf, text.body]);

  async function discard() {
    if (!saved || busy.current || !window.confirm('确定删除这份草稿？')) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await request(csrf, '/drafts/' + saved.id, 'DELETE', { revision: saved.revision });
      if (mounted.current) close();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof AdminError && error.data.current) setConflict(error.data.current);
      else setError(errorText(error));
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  function edit(field: string, value: string) {
    setError('');
    setText((old) => {
      const frontmatter = { ...old.frontmatter };
      if (!value && field !== 'title') delete frontmatter[field];
      else if (field === 'tags') frontmatter.tags = value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
      else frontmatter[field] = value;
      return { ...old, frontmatter };
    });
  }

  return <section class="admin-sheet admin-editor" aria-label="文章编辑器">
    <div class="admin-toolbar">
      <h2>{String(text.frontmatter.title || '文章编辑')}</h2>
      <button class="admin-action" onClick={() => { if (leave.current()) close(); }}>返回列表</button>
    </div>
    {readOnly && <p class="admin-feedback">源文件无法安全编辑，仅供查看。</p>}
    {locked && <p class="admin-meta">{saved?.path ?? detail.path} · 已有文章的别名已锁定</p>}
    {detail.blobSha && saved?.baseBlobSha && detail.blobSha !== saved.baseBlobSha
      && <p class="admin-feedback">Git 原文自草稿建立后已有更新。</p>}
    {error && <p class="admin-feedback" role="alert">{error}</p>}
    <div class="admin-editor-fields">
      {fields.map((field) => {
        const value = text.frontmatter[field];
        const display = String(value ?? '');
        const disabled = readOnly || (field === 'slug' && locked);
        return <label key={field}>{labels[field]}
          {field === 'lang' || field === 'relatedWork' ? <select value={display} disabled={disabled}
            onChange={(event) => edit(field, event.currentTarget.value)}>
            <option value="">未指定</option>
            {field === 'lang' ? <><option value="zh">中文</option><option value="en">English</option></> :
              works.map((work) => <option key={work.slug} value={work.slug}>{work.title}</option>)}
            {display && !(field === 'lang' ? ['zh', 'en'].includes(display) : works.some((work) => work.slug === display)) &&
              <option value={display}>{display}</option>}
          </select> : field === 'publishedAt' || field === 'updatedAt' ? <>
            <input type="datetime-local" value={shanghaiDisplay(value)} disabled={disabled}
              onInput={(event) => {
                const date = event.currentTarget.value;
                if (date !== shanghaiDisplay(value)) edit(field, date ? shanghaiDate(date)?.toISOString() ?? date : '');
              }} />
            <small>上海时间{field === 'publishedAt' && +(shanghaiDate(value) ?? 0) > Date.now() ? ' · 发布时间不能晚于当前时间' : ''}</small>
          </> : <input type="text" defaultValue={Array.isArray(value) ? value.join(', ') : display}
            key={field === 'tags' ? tagsVersion : field}
            value={field === 'tags' ? undefined : display} disabled={disabled}
            onInput={(event) => edit(field, event.currentTarget.value)} />}
        </label>;
      })}
    </div>
    <div class="admin-actions admin-editor-tabs">
      <button class="admin-action" aria-pressed={!preview} onClick={() => setPreview(false)}>正文</button>
      <button class="admin-action" aria-pressed={preview} onClick={() => setPreview(true)}>预览</button>
    </div>
    {preview ? (previewError ? <p role="alert">{previewError}</p> : html
      ? <iframe class="admin-preview" sandbox="" title="Markdown 预览" srcDoc={html} />
      : <p role="status">正在生成预览…</p>) :
      <textarea aria-label="Markdown 正文" class="admin-markdown" rows={16} readOnly={readOnly} value={text.body}
        onInput={(event) => { const body = event.currentTarget.value; setError(''); setText((old) => ({ ...old, body })); }} />}
    {conflict && <div class="admin-feedback">
      <p role="alert">草稿冲突，服务器已有版本 r{conflict.revision}。</p>
      <details open><summary>查看两个版本</summary>
        <div class="admin-diff">
          <div><strong>当前编辑</strong><pre>{JSON.stringify(text.frontmatter, null, 2)}{'\n\n'}{text.body}</pre></div>
          <div><strong>服务器版本</strong><pre>{JSON.stringify(conflict.frontmatter, null, 2)}{'\n\n'}{conflict.body}</pre></div>
        </div>
      </details>
      <div class="admin-actions">
        <button class="admin-action" disabled={saving} onClick={() => void save(true)}>另存为新草稿</button>
        <button class="admin-action" disabled={saving} onClick={() => {
          if (!window.confirm('放弃当前编辑并加载服务器版本？')) return;
          setSaved(conflict); setText(payload(conflict)); setConfirmed(JSON.stringify(payload(conflict)));
          setConflict(undefined); setTagsVersion(tagsVersion + 1);
        }}>加载服务器版本</button>
      </div>
    </div>}
    <div class="admin-actions admin-editor-tabs">
      {!readOnly && <button class="admin-action admin-primary" disabled={saving || !!conflict || (!!saved && !dirty)}
        onClick={() => void save()}>保存草稿</button>}
      {saved && <button class="admin-action" disabled={saving || !!conflict} onClick={() => void discard()}>删除草稿</button>}
      <span role="status">{conflict ? '保存冲突' : saving ? '保存中…' : dirty ? '未保存' : saved ? `已保存 · r${saved.revision}` : ''}</span>
    </div>
  </section>;
}

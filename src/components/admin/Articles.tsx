import { useEffect, useRef, useState } from 'preact/hooks';
import type { Draft } from '../../lib/admin/post-drafts';
import { fields, shanghaiDate, shanghaiDisplay, type Frontmatter } from '../../lib/admin/post-input';
import type { Action, publicJob, Status } from '../../lib/admin/publication-store';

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
  invalid_publication: '请检查标题、别名和文章字段，发布时间不能晚于当前时间。',
  blob_conflict: 'main 上的源文件已变更或路径已被占用。请重新读取后比较。',
  publication_conflict: '草稿已变更或该路径有待核实的提交。请重新读取后比较。',
  publication_pending: '该文章有待核实的提交，请先查看发布状态。',
  revision_conflict: '草稿版本已变更，请重新打开文章。',
  github_rejected: 'GitHub 拒绝了提交，请检查应用授权后重新确认。',
  not_on_main: 'main 上没有可下线的公开文章。',
  write_uncertain: '提交待核实，可以重新查证。',
  workflow_failed: '对应提交的 Actions 运行失败，请打开运行记录。',
  verification_timeout: '正式域名核验超时，可以重新检查。',
};
const statusText: Record<Status, string> = {
  submitted: '已提交请求', unknown: '提交待核实', waiting_build: '等待构建', building: '构建中',
  deploying: '部署中', verifying: '核验中', published: '已上线', unpublished: '已下线',
  failed: '失败', timeout_unknown: '核验超时', superseded: '已被替代',
};
type Publication = ReturnType<typeof publicJob>;
type Work = { slug: string; title: string };
type DraftText = { frontmatter: Frontmatter; body: string };
type Detail = DraftText & { id: string; path: string | null; blobSha: string | null; readOnly: boolean;
  draft: Draft | null; publication?: Publication | null; onlineVersion?: Publication | null };
type Item = { id: string; title?: string; slug?: string; path: string | null; blobSha: string | null;
  onlineDraft: boolean | null; hasDraftChanges: boolean; revision: number | null; draftUpdatedAt: number | null;
  summary?: string; tags?: string[]; category?: string; publishedAt?: string; updatedAt?: string; readOnly: boolean;
  publication?: Publication | null };
type Page = { items: Item[]; page: number; total: number; works: Work[] };

class AdminError extends Error {
  constructor(readonly data: { error?: string; current?: Draft; publication?: Publication }) {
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

  const activeJobs = JSON.stringify(page?.items.flatMap(({ publication }) =>
    publication?.nextPollMs ? [[publication.id, publication.nextPollMs]] : []) ?? []);
  useEffect(() => {
    if (detail) return;
    const controller = new AbortController();
    const timers = new Map<string, number>();
    function poll(id: string, delay: number) {
      timers.set(id, window.setTimeout(() => {
        void request<Publication>(csrf, '/publications/' + id, 'GET', undefined, controller.signal).then((publication) => {
          if (controller.signal.aborted) return;
          setPage((current) => current && { ...current, items: current.items.map((item) =>
            item.publication?.id === id ? { ...item, publication } : item) });
          if (publication.nextPollMs) poll(id, publication.nextPollMs);
        }).catch(() => {
          if (!controller.signal.aborted) poll(id, Math.min(60_000, delay * 2));
        });
      }, delay));
    }
    for (const [id, delay] of JSON.parse(activeJobs) as [string, number][]) poll(id, delay);
    return () => { controller.abort(); timers.forEach((timer) => window.clearTimeout(timer)); };
  }, [csrf, activeJobs, detail]);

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
          <p class="admin-meta"><span>{item.onlineDraft === false ? 'main 公开' : item.onlineDraft ? 'main 草稿' : '未提交'}</span>
            {item.publication && <span>{statusText[item.publication.status]}{item.publication.viaNewer && ' · 随新版上线'}</span>}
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
  const [main, setMain] = useState(detail);
  const [publication, setPublication] = useState(detail.publication);
  const [verified, setVerified] = useState(detail.onlineVersion);
  const [publicationError, setPublicationError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [confirmation, setConfirmation] = useState<{ action: Action; latest: Detail; requestId: string; rebase: boolean }>();
  const refreshedJob = useRef(detail.publication?.committed ? detail.publication.id : undefined);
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
  const writePending = publication?.status === 'submitted' || publication?.status === 'unknown';
  const locked = !!(saved?.path || (!saved && main.path));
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

  const jobId = publication?.id;
  const nextPollMs = publication?.nextPollMs;
  useEffect(() => {
    if (publication?.status === 'published' || publication?.status === 'unpublished') setVerified(publication);
    if (publication?.status === 'superseded') setVerified(undefined);
  }, [publication]);
  async function checkPublication(id: string, signal?: AbortSignal) {
    return request<Publication>(csrf, '/publications/' + id, 'GET', undefined, signal);
  }
  useEffect(() => {
    if (!jobId || !nextPollMs) return;
    const controller = new AbortController();
    let timer: number;
    function poll(delay: number) {
      timer = window.setTimeout(() => {
        void checkPublication(jobId!, controller.signal).then((job) => {
          if (controller.signal.aborted) return;
          setPublication(job);
          setPublicationError('');
          if (job.nextPollMs) poll(job.nextPollMs);
        }).catch((error) => {
          if (controller.signal.aborted) return;
          setPublicationError(errorText(error));
          poll(Math.min(delay * 2, 60_000));
        });
      }, delay);
    }
    poll(nextPollMs);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [csrf, jobId, nextPollMs]);

  useEffect(() => {
    if (!publication?.committed || !saved || refreshedJob.current === publication.id) return;
    const controller = new AbortController();
    void request<Detail>(csrf, '/posts/' + saved.id, 'GET', undefined, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      refreshedJob.current = publication.id;
      setMain(fresh);
      setSaved((old) => old?.id === fresh.draft?.id && old?.revision === fresh.draft?.revision ? fresh.draft : old);
    }).catch(() => {});
    return () => controller.abort();
  }, [csrf, jobId, publication?.committed, saved?.id, nextPollMs]);

  async function review(action: Action) {
    if (busy.current || dirty || writePending) return;
    busy.current = true;
    setPublishing(true);
    setPublicationError('');
    try {
      const latest = saved?.path || main.blobSha
        ? await request<Detail>(csrf, '/posts/' + (saved?.id ?? main.id)) : main;
      if (!mounted.current) return;
      setMain(latest);
      if (saved && latest.draft && latest.draft.revision !== saved.revision) throw new AdminError({ error: 'revision_conflict' });
      const rebase = !!saved && (saved.baseBlobSha !== latest.blobSha ||
        (saved.revision === publication?.revision && (
          publication.status === 'failed' || publication.status === 'superseded' ||
          (publication.action === 'unpublish' && action === 'publish'))));
      setConfirmation({ action, latest, requestId: crypto.randomUUID(), rebase });
    } catch (error) {
      if (mounted.current) setPublicationError(errorText(error));
    } finally {
      busy.current = false;
      if (mounted.current) setPublishing(false);
    }
  }

  async function publish() {
    if (!confirmation || dirty || busy.current) return;
    busy.current = true;
    setPublishing(true);
    setPublicationError('');
    const { action, latest, requestId, rebase } = confirmation;
    try {
      let draft = saved;
      if (!draft) {
        draft = await request<Draft>(csrf, '/drafts', 'POST', { postId: latest.id });
      } else if (rebase) {
        draft = await request<Draft>(csrf, '/publications/rebase', 'POST',
          { draftId: draft.id, revision: draft.revision, blobSha: latest.blobSha });
      }
      if (!mounted.current) return;
      setSaved(draft);
      setConfirmation({ ...confirmation, rebase: false });
      const result = await request<Publication>(csrf, '/publications', 'POST',
        { draftId: draft.id, revision: draft.revision, action, requestId });
      if (!mounted.current) return;
      setPublication(result);
      setConfirmation(undefined);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof AdminError && error.data.publication) {
        setPublication(error.data.publication);
        setConfirmation(undefined);
      }
      setPublicationError(errorText(error));
    } finally {
      busy.current = false;
      if (mounted.current) setPublishing(false);
    }
  }

  async function refreshPublication() {
    if (!publication || busy.current) return;
    busy.current = true;
    setPublishing(true);
    setPublicationError('');
    try {
      const result = publication.status === 'unknown'
        ? await request<Publication>(csrf, '/publications/' + publication.id + '/reconcile', 'POST', {})
        : await checkPublication(publication.id);
      if (mounted.current) setPublication(result);
    } catch (error) {
      if (mounted.current) setPublicationError(errorText(error));
    } finally {
      busy.current = false;
      if (mounted.current) setPublishing(false);
    }
  }

  async function save(copy = false) {
    if (busy.current || readOnly || writePending) return;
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
    if (!dirty || saving || publishing || writePending || confirmation || conflict || error || readOnly) return;
    const timer = window.setTimeout(() => { void save(); }, 1000);
    return () => window.clearTimeout(timer);
  }, [text, dirty, saving, publishing, writePending, confirmation, conflict, error, readOnly]);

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
    if (!saved || busy.current || writePending || !window.confirm('确定删除这份草稿？')) return;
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
    {locked && <p class="admin-meta">{saved?.path ?? main.path} · 已有文章的别名已锁定</p>}
    <section class="admin-publication" aria-label="发布状态">
      <p class="admin-meta">
        <span>线上版本 · {verified?.status === 'published' ? `r${verified.revision} 已核验`
          : verified?.status === 'unpublished' ? '已核验下线' : main.blobSha ? '等待核验或暂无核验记录' : '暂无'}</span>
        {(dirty || (saved && saved.revision !== saved.publishedRevision)) && <span>有未发布改动</span>}
      </p>
      {publishing && <p role="status" class="admin-meta">正在处理发布请求…</p>}
      {publication && <p class="admin-meta" role="status">
        <span>最近{publication.action === 'publish' ? '发布' : '下线'} · {statusText[publication.status]}</span>
        {publication.viaNewer && <span>{publication.action === 'publish' ? '随新版上线' : '随新版下线'}</span>}
        {publication.actionsUrl && <a href={publication.actionsUrl} target="_blank" rel="noreferrer">Actions 运行 #{publication.runAttempt}</a>}
      </p>}
      {publication?.error && <p class="admin-feedback">{messages[publication.error] ?? '发布状态暂不可用。'}</p>}
      {publicationError && publicationError !== messages[publication?.error ?? ''] && <p class="admin-feedback" role="alert">{publicationError}</p>}
      <div class="admin-actions">
        {saved && <button class="admin-action admin-primary" disabled={dirty || saving || publishing || writePending || !!conflict || !!confirmation
          || (publication?.action === 'publish' && publication.revision === saved.revision
            && !['failed', 'superseded'].includes(publication.status))}
          onClick={() => void review('publish')}>{publication?.status === 'failed' && publication.action === 'publish' ? '重新读取并确认发布' : '发布'}</button>}
        {main.blobSha && main.frontmatter.draft !== true && !readOnly && <button class="admin-action"
          disabled={dirty || saving || publishing || writePending || !!conflict || !!confirmation}
          onClick={() => void review('unpublish')}>{publication?.status === 'failed' && publication.action === 'unpublish' ? '重新读取并确认下线' : '下线'}</button>}
        {publication && !publication.nextPollMs && <button class="admin-action" disabled={publishing}
          onClick={() => void refreshPublication()}>{publication.status === 'unknown' ? '查证提交' : '刷新发布状态'}</button>}
      </div>
    </section>
    {confirmation && <PublicationConfirmation action={confirmation.action} latest={confirmation.latest}
      draft={saved ?? text} rebase={confirmation.rebase} disabled={publishing || dirty}
      error={publicationError} cancel={() => setConfirmation(undefined)} confirm={() => void publish()} />}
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
      {!readOnly && <button class="admin-action admin-primary" disabled={saving || publishing || writePending || !!confirmation || !!conflict || (!!saved && !dirty)}
        onClick={() => void save()}>保存草稿</button>}
      {saved && <button class="admin-action" disabled={saving || publishing || writePending || !!confirmation || !!conflict} onClick={() => void discard()}>删除草稿</button>}
      <span role="status">{conflict ? '保存冲突' : saving ? '保存中…' : dirty ? '未保存' : saved ? `已保存 · r${saved.revision}` : ''}</span>
    </div>
  </section>;
}

function PublicationConfirmation({ action, latest, draft, rebase, disabled, error, cancel, confirm }: {
  action: Action; latest: Detail; draft: DraftText; rebase: boolean; disabled: boolean; error: string;
  cancel: () => void; confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const before = latest.body ? latest.body.split('\n') : [];
  const after = draft.body ? draft.body.split('\n') : [];
  let first = 0;
  let last = 0;
  while (first < Math.min(before.length, after.length) && before[first] === after[first]) first++;
  while (first + last < Math.min(before.length, after.length) && before.at(-last - 1) === after.at(-last - 1)) last++;
  const unpublish = action === 'unpublish';
  return <dialog ref={ref} class="admin-sheet admin-confirmation" aria-labelledby="publication-confirm-title"
    onCancel={(event) => { event.preventDefault(); cancel(); }}>
    <h2 id="publication-confirm-title">{unpublish ? '确认下线' : '确认发布'}</h2>
    {error && <p class="admin-feedback" role="alert">{error}</p>}
    <p>{unpublish ? '文章会从站点撤下，评论和 Git 历史均会保留。此次提交基于 main 的公开版本。'
      : '提交后 GitHub 立即公开这些改动（即使构建失败）。'}</p>
    {rebase && <p class="admin-feedback">请比较刚读取的 main 版本。确认会更新草稿的 Git 基线并创建新任务。</p>}
    {unpublish ? <p>{String(latest.frontmatter.title ?? '')} · {String(latest.frontmatter.slug ?? '')}</p> : <>
      <p>别名（slug） {String(latest.frontmatter.slug ?? '新建')} → {String(draft.frontmatter.slug ?? '')}</p>
      <p>标题 {String(latest.frontmatter.title ?? '新建')} → {String(draft.frontmatter.title ?? '')}</p>
      <p>正文差异 · 旧版 {before.length - first - last} 行，新版 {after.length - first - last} 行</p>
      {(before.length !== first + last || after.length !== first + last) && <details open={rebase}>
        <summary>查看正文差异</summary>
        <div class="admin-diff">
          <div><strong>当前 main</strong><pre>{before.slice(first, before.length - last).join('\n')}</pre></div>
          <div><strong>将公开的草稿</strong><pre>{after.slice(first, after.length - last).join('\n')}</pre></div>
        </div>
      </details>}
    </>}
    <div class="admin-actions">
      <button class="admin-action" onClick={cancel}>取消</button>
      <button class="admin-action admin-primary" disabled={disabled} onClick={confirm}>{unpublish ? '确认下线' : '确认提交'}</button>
    </div>
  </dialog>;
}

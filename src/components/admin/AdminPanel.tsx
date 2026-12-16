import { useEffect, useRef, useState } from 'preact/hooks';
import Articles from './Articles';

type State = 'pending' | 'published';
interface Item {
  id: string;
  state: State;
  article: string;
  parentId: string | null;
  isOwner: boolean;
  nick: string;
  body: string;
  createdAt: number;
}
interface Page { items: Item[]; nextCursor: string | null }
interface Filters { state: State; article: string }
interface Draft { parentId: string; body: string; requestId: string }

const API = '/api/admin/moderation';
const states = { pending: '待审', published: '已发布' };
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminPanel({ login, csrf }: { login: string; csrf: string }) {
  const [section, setSection] = useState<'comments' | 'articles'>('comments');
  const [filters, setFilters] = useState<Filters>({ state: 'pending', article: '' });
  const [article, setArticle] = useState('');
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const replyBox = useRef<HTMLTextAreaElement>(null);
  const leaveArticles = useRef(() => true);

  async function send(path: string, method: 'POST' | 'DELETE', input: object = {}) {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(input),
    });
    if (response.status === 401) {
      location.assign('/admin?login=1');
      throw new Error('会话已过期，请重新登录。');
    }
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      const messages: Record<string, string> = {
        not_approvable: '该评论无法批准，请刷新列表。',
        not_rejectable: '该评论已发布，请刷新列表。',
        invalid_parent: '原评论已不可回复。',
        request_conflict: '这次回复的内容与已提交的内容不同。',
        comment_not_found: '该评论已删除。',
      };
      throw new Error(messages[error] ?? '操作失败，请重试。');
    }
  }

  function recordActivity() {
    void send('/api/admin/auth/activity', 'POST').catch(() => {});
  }

  async function load(selected: Filters, cursor?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ state: selected.state });
    if (selected.article) params.set('article', selected.article);
    if (cursor) params.set('cursor', cursor);
    try {
      const response = await fetch(`${API}?${params}`, { signal: controller.signal });
      if (response.status === 401) {
        location.assign('/admin?login=1');
        return;
      }
      if (!response.ok) throw new Error('评论加载失败，请重试。');
      const data = await response.json() as Page;
      if (!controller.signal.aborted) {
        setPage((previous) => ({ items: cursor ? [...previous.items, ...data.items] : data.items, nextCursor: data.nextCursor }));
      }
    } catch {
      if (!controller.signal.aborted) setError('评论加载失败，请重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    void load(filters);
    return () => request.current?.abort();
  }, [filters]);

  useEffect(() => { if (draft?.parentId) replyBox.current?.focus(); }, [draft?.parentId]);

  function applyFilters(next: Filters) {
    recordActivity();
    setPage({ items: [], nextCursor: null });
    setNotice('');
    setDraft(null);
    setConfirmDelete(null);
    setFilters(next);
  }

  async function action(path: string, method: 'POST' | 'DELETE', input: object, success: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await send(path, method, input);
      setDraft(null);
      setConfirmDelete(null);
      setNotice(success);
      await load(filters);
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (!leaveArticles.current()) return;
    setBusy(true);
    setError('');
    try {
      await send('/api/admin/auth/logout', 'POST');
      location.assign('/admin?login=1');
    } catch (error) {
      setError(error instanceof Error ? error.message : '退出失败，请重试。');
      setBusy(false);
    }
  }

  return (
    <div class="admin-shell">
      <header class="admin-header">
        <h1>站长后台</h1>
        <div class="admin-account">
          <span>GitHub <strong>@{login}</strong></span>
          <button type="button" class="admin-action" disabled={busy} onClick={logout}>退出</button>
        </div>
      </header>
      <nav class="admin-nav" aria-label="后台导航">
        <button type="button" aria-current={section === 'comments' ? 'page' : undefined} disabled={busy}
          onClick={() => { if (leaveArticles.current()) { setSection('comments'); recordActivity(); } }}>评论</button>
        <button type="button" aria-current={section === 'articles' ? 'page' : undefined} disabled={busy}
          onClick={() => { setSection('articles'); recordActivity(); }}>文章</button>
      </nav>

      <main>
        {error && <p role="alert" class="admin-feedback">{error}</p>}
        {notice && <p role="status" class="admin-feedback">{notice}</p>}
        {section === 'articles' ? (
          <Articles csrf={csrf} leave={leaveArticles} />
        ) : (
          <>
            <div class="admin-toolbar">
              <div class="admin-switch" role="group" aria-label="评论状态">
                {(['pending', 'published'] as const).map((state) => (
                  <button key={state} type="button" class="admin-action" aria-pressed={filters.state === state}
                    disabled={busy} onClick={() => applyFilters({ ...filters, state })}>{states[state]}</button>
                ))}
              </div>
              <form class="admin-filter" onSubmit={(event) => {
                event.preventDefault();
                const key = article.trim();
                applyFilters({ ...filters, article: key && !key.startsWith('archives/') ? `archives/${key}` : key });
              }}>
                <label for="article-filter">文章</label>
                <input id="article-filter" type="search" placeholder="archives/文章别名" value={article} maxLength={450}
                  onInput={(event) => setArticle(event.currentTarget.value)} />
                <button class="admin-action" disabled={busy}>筛选</button>
              </form>
            </div>
            <section aria-label="评论列表" aria-busy={loading}>
              {loading && <p role="status" class="admin-empty">正在加载评论…</p>}
              {!loading && !error && !page.items.length && <p class="admin-empty">没有符合条件的评论。</p>}
              {!loading && error && !page.items.length && <button class="admin-action" type="button"
                onClick={() => { recordActivity(); void load(filters); }}>重新加载</button>}
              <ul class="admin-comments">
                {page.items.map((item) => (
                  <li key={item.id} class={item.parentId ? 'admin-sheet admin-reply' : 'admin-sheet'} id={item.id}>
                    <div class="admin-item-head">
                      <strong>{item.nick}</strong>
                      {item.isOwner && <span class="admin-owner">站长</span>}
                      <time dateTime={new Date(item.createdAt).toISOString()}>{date.format(item.createdAt)}</time>
                    </div>
                    <p class="admin-meta">
                      <span>{item.article}</span><span>{states[item.state]}</span>
                      {item.parentId && <span>回复 · {item.parentId}</span>}
                    </p>
                    <p class="admin-comment-body">{item.body}</p>
                    <div class="admin-actions">
                      {item.state === 'pending' ? (
                        <>
                          <button type="button" class="admin-action admin-primary" disabled={busy || loading}
                            onClick={() => action(API, 'POST', { action: 'approve', id: item.id }, '评论已批准。')}>批准</button>
                          <button type="button" class="admin-action" disabled={busy || loading}
                            onClick={() => action(API, 'POST', { action: 'reject', id: item.id }, '评论已拒绝。')}>拒绝</button>
                        </>
                      ) : (
                        <>
                          {!item.parentId && <button type="button" class="admin-action" disabled={busy || loading}
                            aria-expanded={draft?.parentId === item.id} onClick={() => {
                              recordActivity();
                              setDraft((current) => current?.parentId === item.id ? current
                                : { parentId: item.id, body: '', requestId: crypto.randomUUID() });
                            }}>站长回复</button>}
                          <button type="button" class="admin-action" disabled={busy || loading}
                            aria-expanded={confirmDelete === item.id}
                            onClick={() => setConfirmDelete(item.id)}>删除</button>
                        </>
                      )}
                    </div>
                    {confirmDelete === item.id && (
                      <div class="admin-confirm">
                        <p>确定删除这条评论？</p>
                        <button type="button" class="admin-action admin-primary" disabled={busy}
                          onClick={() => action(`${API}?id=${item.id}`, 'DELETE', {}, '评论已删除。')}>确认删除</button>
                        <button type="button" class="admin-action" disabled={busy} onClick={() => setConfirmDelete(null)}>取消</button>
                      </div>
                    )}
                    {draft?.parentId === item.id && (
                      <form class="admin-reply-form" onSubmit={(event) => {
                        event.preventDefault();
                        void action(API, 'POST', { action: 'reply', ...draft }, '站长回复已发布。');
                      }}>
                        <label for="owner-reply">站长回复</label>
                        <textarea id="owner-reply" rows={4} value={draft.body} ref={replyBox} required maxLength={1500} disabled={busy}
                          onInput={(event) => setDraft({ ...draft, body: event.currentTarget.value, requestId: crypto.randomUUID() })} />
                        <div class="admin-actions">
                          <button class="admin-action admin-primary" disabled={busy || !draft.body.trim()}>发布回复</button>
                          <button type="button" class="admin-action" disabled={busy} onClick={() => setDraft(null)}>取消</button>
                        </div>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              {page.nextCursor && <button type="button" class="admin-action admin-more" disabled={loading || busy}
                onClick={() => { recordActivity(); void load(filters, page.nextCursor ?? undefined); }}>加载更多</button>}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

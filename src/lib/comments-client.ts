import { createCommentChallenge } from './comments-client-turnstile';
import { REPLY_PAGE_SIZE, type Comment, type CommentPage } from './comments-types';

export function mountComments(section: HTMLElement) {
  const list = section.querySelector<HTMLOListElement>('[data-comment-list]')!;
  const listStatus = section.querySelector<HTMLElement>('[data-comment-list-status]')!;
  const form = section.querySelector<HTMLFormElement>('[data-comment-form]')!;
  const nick = form.querySelector<HTMLInputElement>('[name=nick]')!;
  const body = form.querySelector<HTMLTextAreaElement>('[name=body]')!;
  const website = form.querySelector<HTMLInputElement>('[name=website]')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const formStatus = form.querySelector<HTMLElement>('[data-comment-form-status]')!;
  const reply = form.querySelector<HTMLElement>('[data-comment-reply]')!;
  const replyLabel = form.querySelector<HTMLElement>('[data-comment-reply-label]')!;
  const cancel = form.querySelector<HTMLButtonElement>('[data-comment-cancel]')!;
  const contact = form.querySelector<HTMLElement>('[data-comment-contact]')!;
  const verification = form.querySelector<HTMLElement>('[data-comment-verification-widget]')!;
  const verificationStatus = form.querySelector<HTMLElement>('[data-comment-verification-status]')!;
  const more = section.querySelector<HTMLButtonElement>('[data-comment-more]')!;

  const endpoint = '/api/comments?' + new URLSearchParams({ slug: section.dataset.slug ?? location.pathname });
  const storageKey = 'vincentko:comment-author';
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
  const roots = new Map<string, Comment>();
  const replies = new Map<string, Map<string, Comment>>();
  const replyCursors = new Map<string, string | null>();
  let nextCursor: string | null = null;
  let parentId: string | null = null;
  let submitting = false;
  let attempt: { fingerprint: string; key: string; token?: string } | undefined;
  let sessionCheck: Promise<boolean> | undefined;

  const challenge = createCommentChallenge(verification, section.dataset.siteKey ?? '', () => {
    if (attempt) attempt.token = undefined;
  }, (loading) => {
    verificationStatus.textContent = loading ? '正在加载人机验证…' : '';
  });

  try {
    nick.value = localStorage.getItem(storageKey) ?? '';
  } catch {
    // The form also works when browser storage is disabled.
  }

  function selectParent(comment?: Comment) {
    parentId = comment?.id ?? null;
    reply.hidden = !comment;
    replyLabel.textContent = comment ? `回复 @${comment.nick}` : '';
  }

  function merge(comment: Comment) {
    if (!comment.parentId) {
      roots.set(comment.id, comment);
      for (const child of comment.replies) merge(child);
      const last = comment.replies.at(-1);
      if (last && comment.replies.length === REPLY_PAGE_SIZE && !replyCursors.has(comment.id)) {
        replyCursors.set(comment.id, `${last.createdAt / 1000}.${last.id}`);
      }
      return;
    }
    let group = replies.get(comment.parentId);
    if (!group) {
      group = new Map();
      replies.set(comment.parentId, group);
    }
    group.set(comment.id, comment);
  }

  function byDate(left: Comment, right: Comment) {
    return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
  }

  function renderComment(comment: Comment) {
    const item = document.createElement('li');
    const meta = document.createElement('div');
    meta.className = 'comment-meta';
    const name = document.createElement('strong');
    name.textContent = comment.nick;
    const time = document.createElement('time');
    const date = new Date(comment.createdAt);
    time.dateTime = date.toISOString();
    time.textContent = dateFormat.format(date);
    meta.append(name, time);
    if (comment.isOwner) {
      const owner = document.createElement('span');
      owner.className = 'comment-owner';
      owner.textContent = '站长';
      meta.append(owner);
    }
    item.append(meta);

    if (comment.body) {
      const text = document.createElement('p');
      text.className = 'comment-body';
      text.textContent = comment.body;
      item.append(text);
    }

    if (comment.parentId) {
      item.dataset.reply = '';
    } else if (comment.body) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '回复';
      button.setAttribute('aria-label', `回复 @${comment.nick}`);
      button.addEventListener('click', () => {
        selectParent(comment);
        body.focus();
      });
      item.append(button);
    }
    return item;
  }

  function renderList() {
    const nodes = [];
    for (const comment of [...roots.values()].sort((left, right) => byDate(right, left))) {
      nodes.push(renderComment(comment));
      const thread = replies.get(comment.id);
      if (thread) nodes.push(...[...thread.values()].sort(byDate).map(renderComment));
      const cursor = replyCursors.get(comment.id);
      if (cursor) {
        const item = document.createElement('li');
        item.dataset.reply = '';
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '更多回复';
        button.addEventListener('click', async () => {
          button.disabled = true;
          await loadComments(cursor, comment.id);
          button.disabled = false;
        });
        item.append(button);
        nodes.push(item);
      }
    }
    list.replaceChildren(...nodes);
    listStatus.textContent = roots.size ? '' : '还没有评论';
    more.hidden = !nextCursor;
  }

  async function loadComments(cursor?: string, parent?: string) {
    if (!roots.size) listStatus.textContent = '评论加载中…';
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    if (parent) params.set('parentId', parent);
    try {
      const response = await fetch(endpoint + '&' + params);
      if (!response.ok) throw new Error();
      const data: CommentPage = await response.json();
      for (const comment of data.items) merge(comment);
      if (parent) replyCursors.set(parent, data.nextCursor);
      else nextCursor = data.nextCursor;
      renderList();
    } catch {
      listStatus.textContent = '评论暂时无法加载，请刷新后重试。';
    }
  }

  function updateSubmit() {
    submit.disabled = submitting || !body.value.trim();
    submit.textContent = submitting ? '发布中…' : '发布评论';
  }

  function resetVerification() {
    if (attempt) attempt.token = undefined;
    void challenge.reset();
  }

  function turnstileRequired() {
    sessionCheck ??= fetch('/api/comments/session', { signal: AbortSignal.timeout(5000) })
      .then(async (response) => {
        if (!response.ok) return true;
        const session: { turnstileRequired?: boolean } = await response.json();
        return session.turnstileRequired !== false;
      })
      .catch(() => true);
    return sessionCheck;
  }

  function preloadVerification() {
    if (submitting) return;
    void turnstileRequired()
      .then((required) => required && !submitting ? challenge.prepare() : undefined)
      .catch(() => {});
  }

  cancel.addEventListener('click', () => {
    selectParent();
    body.focus();
  });
  body.addEventListener('input', updateSubmit);
  form.addEventListener('focusin', (event) => {
    if (event.target === nick || event.target === body) preloadVerification();
  });
  more.addEventListener('click', async () => {
    if (!nextCursor) return;
    more.disabled = true;
    await loadComments(nextCursor);
    more.disabled = false;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting || !body.value.trim()) return;
    submitting = true;
    formStatus.textContent = '';
    contact.hidden = true;
    updateSubmit();
    const draft = { nick: nick.value.trim(), body: body.value.trim(), parentId, website: website.value };
    const fingerprint = JSON.stringify(draft);
    if (!attempt || attempt.fingerprint !== fingerprint) {
      if (attempt) resetVerification();
      attempt = { fingerprint, key: crypto.randomUUID() };
    }
    const submission = attempt;
    try {
      async function send(token?: string) {
        return fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...draft, requestKey: submission.key, turnstileToken: token }),
          signal: AbortSignal.timeout(15_000),
        });
      }

      let response: Response | undefined;
      if (!await turnstileRequired()) {
        response = await send();
        if ((response.status === 400 || response.status === 403)
          && (await response.clone().json().catch(() => null))?.error === 'turnstile_required') {
          sessionCheck = Promise.resolve(true);
          formStatus.textContent = '验证已过期，请完成人机验证。草稿已保留。';
          response = undefined;
        }
      }
      if (!response) {
        try {
          submission.token ??= await challenge.execute();
        } catch {
          formStatus.textContent = '暂时无法完成人机验证，草稿已保留，请重试。';
          contact.hidden = false;
          return;
        }
        response = await send(submission.token);
      }
      if (response.status !== 201 && response.status !== 202) {
        const result: { error?: string } = await response.json();
        if (response.status !== 503) resetVerification();
        switch (result.error) {
          case 'rate_limited': {
            const retryAfter = response.headers.get('Retry-After') ?? '';
            const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter) : 0;
            formStatus.textContent = Number.isSafeInteger(seconds) && seconds > 0
              ? `评论发得有点快，请 ${seconds} 秒后再试。`
              : '评论发得有点快，请稍后再试。';
            break;
          }
          case 'invalid_parent':
            formStatus.textContent = '这条评论已无法回复，可取消回复后重新发布。';
            break;
          case 'reserved_nick':
            formStatus.textContent = '这个昵称已保留，请换一个。';
            break;
          case 'duplicate_comment':
            formStatus.textContent = '这条评论已经提交，请勿重复发布。';
            break;
          case 'rejected':
            formStatus.textContent = '未能受理这条评论，请检查正文和链接。';
            break;
          case 'turnstile_failed':
          case 'turnstile_required':
          case 'verification_unavailable':
            formStatus.textContent = '人机验证暂不可用，草稿已保留，请重试。';
            contact.hidden = false;
            break;
          default:
            formStatus.textContent = '发布失败，草稿已保留，请稍后重试。';
        }
        return;
      }

      if (response.status === 201) {
        merge(await response.json() as Comment);
        renderList();
      }
      if (body.value.trim() === draft.body) body.value = '';
      if (parentId === draft.parentId) selectParent();
      attempt = undefined;
      sessionCheck = undefined;
      void challenge.remove().catch(() => {});
      formStatus.textContent = response.status === 202 ? '评论已受理，审核通过后会显示。' : '评论已发布。';
      try {
        localStorage.setItem(storageKey, draft.nick);
      } catch {
        // Saving a nickname is optional.
      }
    } catch {
      formStatus.textContent = '网络请求未完成，草稿已保留，请重试。';
    } finally {
      submitting = false;
      updateSubmit();
    }
  });

  form.hidden = false;
  updateSubmit();
  void loadComments();

  const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) startPreload();
  });
  let preloadStarted = false;
  function startPreload() {
    if (preloadStarted) return;
    preloadStarted = true;
    observer?.disconnect();
    preloadVerification();
  }
  observer?.observe(section);
  if (typeof requestIdleCallback === 'function') requestIdleCallback(startPreload, { timeout: 1000 });
  else window.setTimeout(startPreload, 1000);
}

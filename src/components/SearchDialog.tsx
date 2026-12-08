import type {
  TargetedCompositionEvent,
  TargetedInputEvent,
  TargetedKeyboardEvent,
  TargetedMouseEvent,
  TargetedPointerEvent,
} from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_SEARCH_LIMIT,
  SearchIndexError,
  filterSearchEntries,
  getMatchContext,
  highlightSegments,
  loadSearchIndex,
  type SearchEntry,
} from '../lib/search';
import { setScrollLock } from '../lib/scroll-lock';
import { isImeComposing, shouldHandleSearchShortcut } from '../lib/shortcuts';
import './SearchDialog.css';

const INDEX_URL = '/search-index.json';
const RESULTS_ID = 'search-results';
const TYPE_LABEL: Record<SearchEntry['type'], string> = { work: '作品', post: '文章' };

type IndexState = 'idle' | 'loading' | 'ready' | 'error';

/** One request per page view, shared across open/close cycles; reset on failure so retry works. */
let indexRequest: Promise<SearchEntry[]> | undefined;

function requestSearchIndex(): Promise<SearchEntry[]> {
  indexRequest ??= loadSearchIndex(INDEX_URL).catch((error: unknown) => {
    indexRequest = undefined;
    throw error;
  });
  return indexRequest;
}

function describeIndexError(error: unknown): string {
  if (error instanceof SearchIndexError) {
    if (error.reason === 'http') return `搜索索引加载失败（HTTP ${error.status ?? '错误'}）。`;
    if (error.reason === 'network') return '网络连接中断，搜索索引没能加载。';
    return '搜索索引的格式有误，没能读取。';
  }
  return '搜索索引没能加载。';
}

const optionId = (index: number) => `search-option-${index}`;

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(text, query).map((segment, index) =>
        segment.match ? <mark key={index}>{segment.text}</mark> : segment.text
      )}
    </>
  );
}

/**
 * ⌘K / Ctrl+K site search (Preact island, `client:idle`).
 *
 * Opens on the shortcut or on an `open-search` window event (dispatched by the
 * header button), loads `/search-index.json` on first open, filters titles, tags,
 * summaries and full body text with `filterSearchEntries`, and supports ↑ ↓ ↵
 * (⌘/Ctrl+↵ opens a new tab) and Esc.
 */
export default function SearchDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const pointerDownOnBackdrop = useRef(false);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [entries, setEntries] = useState<SearchEntry[]>([]);
  const [indexState, setIndexState] = useState<IndexState>('idle');
  const [indexError, setIndexError] = useState<unknown>(null);

  /** Latest `open` for the window listener, which is registered once. */
  const openRef = useRef(open);
  openRef.current = open;

  const results = useMemo(() => filterSearchEntries(entries, query), [entries, query]);
  const totals = useMemo(
    () => ({
      posts: entries.filter((entry) => entry.type === 'post').length,
      works: entries.filter((entry) => entry.type === 'work').length,
    }),
    [entries]
  );

  const hasQuery = query.trim().length > 0;
  const showResults = indexState === 'ready' && hasQuery && results.length > 0;
  const active = showResults ? Math.min(activeIndex, results.length - 1) : -1;

  const close = useCallback(() => setOpen(false), []);

  const requestIndex = useCallback(() => {
    setIndexState('loading');
    setIndexError(null);
    requestSearchIndex().then(
      (data) => {
        setEntries(data);
        setIndexState('ready');
      },
      (error: unknown) => {
        console.warn('[search] Could not load the search index.', error);
        setIndexError(error);
        setIndexState('error');
      }
    );
  }, []);

  // Global shortcut and the header trigger. Replays a request queued before hydration.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !shouldHandleSearchShortcut(event, { dialogOpen: openRef.current })) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    const onOpenRequest = () => setOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('open-search', onOpenRequest);
    window.__searchReady = true;
    if (window.__searchQueued) {
      window.__searchQueued = false;
      setOpen(true);
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('open-search', onOpenRequest);
      window.__searchReady = false;
    };
  }, []);

  // Keep the native <dialog> (focus trap, top layer, inert page) in sync with state.
  // The scroll lock lives exactly as long as an open dialog, including on unmount.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }

    if (!dialog.open) {
      const focused = document.activeElement;
      returnFocusRef.current = focused instanceof HTMLElement ? focused : null;
      dialog.showModal();
    }
    setScrollLock('search', true);
    inputRef.current?.focus();
    inputRef.current?.select();

    return () => setScrollLock('search', false);
  }, [open]);

  useEffect(() => {
    if (open && indexState === 'idle') requestIndex();
  }, [open, indexState, requestIndex]);

  useEffect(() => {
    if (active < 0) return;
    resultsRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  const updateQuery = (value: string) => {
    setQuery(value);
    setActiveIndex(0);
  };

  /* While an IME is composing (pinyin, kana…), wait for the committed text. */
  const onInput = (event: TargetedInputEvent<HTMLInputElement>) => {
    if (event.isComposing) return;
    updateQuery(event.currentTarget.value);
  };

  const onCompositionEnd = (event: TargetedCompositionEvent<HTMLInputElement>) => {
    updateQuery(event.currentTarget.value);
  };

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!showResults) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((Math.max(active, 0) + step + results.length) % results.length);
        return;
      }
      case 'Enter': {
        const entry = showResults ? results[active] : undefined;
        if (!entry) return;
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) {
          window.open(entry.url, '_blank', 'noopener');
        } else {
          close();
          window.location.assign(entry.url);
        }
        return;
      }
      case 'Escape':
        event.preventDefault();
        close();
        return;
    }
  };

  const onDialogClose = () => {
    setOpen(false);
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  };

  const onDialogCancel = (event: Event) => {
    event.preventDefault();
    close();
  };

  /* Close on a backdrop click, but not when a text selection drag ends outside the panel. */
  const onDialogPointerDown = (event: TargetedPointerEvent<HTMLDialogElement>) => {
    pointerDownOnBackdrop.current = event.target === event.currentTarget;
  };

  const onDialogClick = (event: TargetedMouseEvent<HTMLDialogElement>) => {
    if (pointerDownOnBackdrop.current && event.target === event.currentTarget) close();
    pointerDownOnBackdrop.current = false;
  };

  let status = '';
  if (indexState === 'error') status = `${describeIndexError(indexError)}检查网络后重新加载。`;
  else if (indexState !== 'ready') status = '正在载入索引…';
  else if (!hasQuery) {
    status =
      totals.posts + totals.works > 0
        ? `输入关键词，在 ${totals.posts} 篇文章和 ${totals.works} 个作品的标题、标签与正文中搜索。`
        : '还没有可以搜索的内容。';
  } else if (results.length === 0) status = `没有找到与「${query.trim()}」相关的内容，换个关键词试试。`;

  const countLabel =
    results.length >= DEFAULT_SEARCH_LIMIT ? `前 ${results.length} 条结果` : `${results.length} 条结果`;

  return (
    <dialog
      ref={dialogRef}
      class="search-dialog"
      aria-label="站内搜索"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
      onPointerDown={onDialogPointerDown}
      onClick={onDialogClick}
    >
      <div class="search-panel">
        <div class="search-field">
          <svg class="search-field-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="8.75" cy="8.75" r="5.75" stroke="currentColor" stroke-width="1.5" />
            <path d="m13 13 4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
          <input
            ref={inputRef}
            class="search-input"
            type="text"
            role="combobox"
            aria-label="搜索文章与作品"
            aria-autocomplete="list"
            aria-controls={RESULTS_ID}
            aria-expanded={showResults}
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            placeholder="搜索文章与作品"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck={false}
            enterkeyhint="go"
            onInput={onInput}
            onCompositionEnd={onCompositionEnd}
            onKeyDown={onKeyDown}
          />
          <button type="button" class="search-close" onClick={close} aria-label="关闭搜索">
            <kbd>esc</kbd>
          </button>
        </div>

        <div class="search-body" ref={resultsRef}>
          <div class="search-state">
            <p class="search-status" role="status">
              {status}
            </p>
            {indexState === 'error' && (
              <button type="button" class="search-retry" onClick={requestIndex}>
                重新加载
              </button>
            )}
          </div>

          {/* Always rendered so aria-controls resolves; options exist only while shown. */}
          <div id={RESULTS_ID} role="listbox" aria-label="搜索结果" class="search-results" hidden={!showResults}>
            {showResults &&
              results.map((entry, index) => {
                const context = getMatchContext(entry, query);
                return (
                  <a
                    key={entry.url}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === active}
                    data-index={index}
                    href={entry.url}
                    tabIndex={-1}
                    class="search-option"
                    onMouseMove={() => {
                      if (index !== active) setActiveIndex(index);
                    }}
                  >
                    <span class="search-badge" data-type={entry.type}>
                      {TYPE_LABEL[entry.type]}
                    </span>
                    <span class="search-option-text">
                      <span class="search-option-title">
                        <Highlighted text={entry.title} query={query} />
                      </span>
                      {(context ?? entry.summary) && (
                        <span class="search-option-summary" data-context={context ? '' : undefined}>
                          <Highlighted text={context ?? entry.summary} query={query} />
                        </span>
                      )}
                    </span>
                    {entry.date && (
                      <time class="search-option-date" dateTime={entry.date}>
                        {entry.date}
                      </time>
                    )}
                  </a>
                );
              })}
          </div>
        </div>

        <footer class="search-footer">
          <span class="search-hints" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              选择
            </span>
            <span>
              <kbd>↵</kbd>
              打开
            </span>
            <span>
              <kbd>esc</kbd>
              关闭
            </span>
          </span>
          <span class="search-count" aria-live="polite">
            {showResults ? countLabel : ''}
          </span>
        </footer>
      </div>
    </dialog>
  );
}

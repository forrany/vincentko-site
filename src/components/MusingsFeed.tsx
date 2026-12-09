/**
 * Blinko musings island.
 *
 * - `full` (/musings): tag filter chips, image grids with zoom, "加载更多".
 * - `compact` (home page): the latest few notes, no paging or filters.
 *
 * Every state is explicit (see `lib/musings-feed.ts`): skeleton while loading,
 * a calm note when empty or not yet connected, a retry when Blinko is down
 * with nothing cached, and a quiet banner when showing the cached snapshot.
 *
 * `contentHtml` arrives sanitized by the endpoint and is sanitized again here,
 * once, before it enters state; `MusingsView` renders it as given.
 */
import { useCallback, useEffect, useReducer, useRef } from 'preact/hooks';
import { openLightbox } from '../lib/lightbox';
import {
  collectMusingTags,
  createMusingsFeedState,
  fetchMusingsPage,
  filterMusingsByTag,
  formatMusingTime,
  musingsFeedReducer,
  readMusingsCache,
  writeMusingsCache,
  type MusingItem,
  type MusingsFeedState,
  type MusingsPayload,
} from '../lib/musings-feed';
import { sanitizeHtml } from '../lib/safe-html';
import './MusingsFeed.css';

export type MusingsVariant = 'full' | 'compact';

interface MusingsFeedProps {
  size?: number;
  limit?: number;
  variant?: MusingsVariant;
}

const COMPACT_IMAGE_LIMIT = 3;

function sanitizePayload(payload: MusingsPayload): MusingsPayload {
  return {
    ...payload,
    items: payload.items.map((item) => ({ ...item, contentHtml: sanitizeHtml(item.contentHtml) })),
  };
}

function initializeFeed(size: number): MusingsFeedState {
  const initial = createMusingsFeedState(size);
  const cached = readMusingsCache(1, size);
  return cached ? musingsFeedReducer(initial, { type: 'loaded', payload: sanitizePayload(cached) }) : initial;
}

export default function MusingsFeed({ size = 20, limit, variant = 'full' }: MusingsFeedProps) {
  const [state, dispatch] = useReducer(musingsFeedReducer, size, initializeFeed);
  const loadingFirst = useRef(false);
  const loadingMore = useRef(false);
  const alive = useRef(true);

  const load = useCallback(async (retry = false) => {
    if (loadingFirst.current) return;
    loadingFirst.current = true;
    if (retry) dispatch({ type: 'request' });
    try {
      const payload = await fetchMusingsPage(1, size);
      if (alive.current) {
        writeMusingsCache(payload);
        dispatch({ type: 'loaded', payload: sanitizePayload(payload) });
      }
    } catch {
      if (alive.current) dispatch({ type: 'failed' });
    } finally {
      loadingFirst.current = false;
    }
  }, [size]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const loadMore = async () => {
    if (loadingMore.current || state.status !== 'ready' || !state.hasMore) return;
    loadingMore.current = true;
    dispatch({ type: 'request-more' });
    try {
      const payload = sanitizePayload(await fetchMusingsPage(state.page + 1, size));
      if (alive.current) dispatch({ type: 'loaded-more', payload });
    } catch {
      if (alive.current) dispatch({ type: 'failed-more' });
    } finally {
      loadingMore.current = false;
    }
  };

  // Session storage is client-only. Leave the SSR island empty so repeat
  // visits never paint a server skeleton before the cached notes hydrate.
  if (typeof window === 'undefined') return null;

  return (
    <MusingsView
      state={state}
      variant={variant}
      limit={limit}
      onRetry={() => void load(true)}
      onLoadMore={() => void loadMore()}
      onSelectTag={(tag) => dispatch({ type: 'select-tag', tag })}
      onOpenImage={(src, trigger) => openLightbox({ src, trigger })}
    />
  );
}

export interface MusingsViewProps {
  state: MusingsFeedState;
  variant?: MusingsVariant;
  limit?: number;
  onRetry?: () => void;
  onLoadMore?: () => void;
  onSelectTag?: (tag: string | null) => void;
  onOpenImage?: (src: string, trigger: HTMLElement) => void;
}

/** Presentational feed: applies the display limit without changing feed state. */
export function MusingsView({
  state,
  variant = 'full',
  limit,
  onRetry,
  onLoadMore,
  onSelectTag,
  onOpenImage,
}: MusingsViewProps) {
  const compact = variant === 'compact';

  if (state.status === 'loading') return <MusingsSkeleton count={compact ? 3 : 4} variant={variant} />;

  if (state.status === 'empty' || state.status === 'unconfigured') {
    return (
      <div class="musings" data-variant={variant} data-state={state.status}>
        <p class="musings-note">
          {state.status === 'empty' ? '这里还没有公开的随想。' : '随想还没有接入数据源。'}
          {!compact && (
            <>
              {' '}
              先去读读<a href="/posts">文章</a>吧。
            </>
          )}
        </p>
      </div>
    );
  }

  if (state.status === 'degraded') {
    return (
      <div class="musings" data-variant={variant} data-state="degraded">
        <div class="musings-note musings-note-error" role="alert">
          <p>随想服务暂时没有响应，也没有可显示的缓存。</p>
          <button type="button" class="musings-retry" onClick={onRetry}>
            重试
          </button>
        </div>
      </div>
    );
  }

  const tags = compact ? [] : collectMusingTags(state.items);
  const matching = compact ? state.items : filterMusingsByTag(state.items, state.activeTag);
  const visible = limit !== undefined && Number.isInteger(limit) && limit > 0
    ? matching.slice(0, limit)
    : matching;
  const fetchedAt = state.fetchedAt ? formatMusingTime(state.fetchedAt) : null;

  return (
    <div class="musings" data-variant={variant} data-state="ready">
      {tags.length > 0 && (
        <div class="musings-filter" role="group" aria-label="按标签筛选随想">
          <button
            type="button"
            class="musings-chip"
            aria-pressed={state.activeTag === null}
            onClick={() => onSelectTag?.(null)}
          >
            全部
          </button>
          {tags.map(({ tag, count }) => (
            <button
              key={tag}
              type="button"
              class="musings-chip"
              aria-pressed={state.activeTag === tag}
              onClick={() => onSelectTag?.(tag)}
            >
              #{tag}
              <span class="musings-chip-count" aria-label={`${count} 条`}>
                {count}
              </span>
            </button>
          ))}
        </div>
      )}

      {!compact && (
        <p class="sr-only" role="status">
          {state.activeTag ? `已筛选 #${state.activeTag}，共 ${visible.length} 条随想` : ''}
        </p>
      )}

      {state.stale && (
        <p class="musings-banner" data-stale>
          随想服务暂时没有响应，下面是{fetchedAt ? ` ${fetchedAt} ` : '最近一次'}保存的内容。
        </p>
      )}

      {state.items.length === 0 && state.hasMore && (
        <p class="musings-note">
          本页没有公开闪念。{compact && <a href="/musings">查看全部随想</a>}
        </p>
      )}

      <ol class="musings-list">
        {visible.map((item) => (
          <MusingEntry
            key={item.id}
            item={item}
            compact={compact}
            activeTag={state.activeTag}
            onSelectTag={onSelectTag}
            onOpenImage={onOpenImage}
          />
        ))}
      </ol>

      {!compact && (state.hasMore || state.loadMoreError) && (
        <div class="musings-more">
          {state.loadMoreError ? (
            <p class="musings-more-error" role="alert">
              没能加载更多随想。
              <button type="button" class="musings-retry" onClick={onLoadMore}>
                重试
              </button>
            </p>
          ) : (
            <button
              type="button"
              class="btn btn-secondary"
              onClick={onLoadMore}
              disabled={state.loadingMore}
              aria-busy={state.loadingMore}
            >
              {state.loadingMore ? '加载中…' : '加载更多'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface MusingEntryProps {
  item: MusingItem;
  compact: boolean;
  activeTag: string | null;
  onSelectTag?: (tag: string | null) => void;
  onOpenImage?: (src: string, trigger: HTMLElement) => void;
}

function MusingEntry({ item, compact, activeTag, onSelectTag, onOpenImage }: MusingEntryProps) {
  const [date, time] = formatMusingTime(item.createdAt).split(' ');
  const images = compact ? item.images.slice(0, COMPACT_IMAGE_LIMIT) : item.images;
  const hiddenImages = item.images.length - images.length;

  return (
    <li class="musing">
      <article class="musing-article">
        <p class="musing-time">
          <time dateTime={item.createdAt}>
            <span class="musing-date">{date}</span>
            {time && <span class="musing-clock">{time}</span>}
          </time>
        </p>
        <div class="musing-content">
          {item.contentHtml && (
            <div class="musing-body" dangerouslySetInnerHTML={{ __html: item.contentHtml }} />
          )}

          {images.length > 0 && (
            <ul class="musing-images" data-count={Math.min(images.length, 3)}>
              {images.map((src, index) => (
                <li key={src}>
                  <button
                    type="button"
                    class="musing-image"
                    aria-label={`放大第 ${index + 1} 张图片（共 ${item.images.length} 张）`}
                    onClick={(event) => onOpenImage?.(src, event.currentTarget)}
                  >
                    <img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src={src} />
                    {hiddenImages > 0 && index === images.length - 1 && (
                      <span class="musing-image-more" aria-hidden="true">
                        +{hiddenImages}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {item.tags.length > 0 && (
            <ul class="musing-tags" aria-label="标签">
              {item.tags.map((tag) => (
                <li key={tag}>
                  {compact || !onSelectTag ? (
                    <span class="musing-tag">#{tag}</span>
                  ) : (
                    <button
                      type="button"
                      class="musing-tag"
                      aria-pressed={activeTag === tag}
                      onClick={() => onSelectTag(tag)}
                    >
                      #{tag}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </article>
    </li>
  );
}

function MusingsSkeleton({ count, variant }: { count: number; variant: MusingsVariant }) {
  return (
    <div class="musings" data-variant={variant} data-state="loading" aria-busy="true">
      <p class="sr-only" role="status">
        正在加载随想…
      </p>
      <ol class="musings-list" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <li key={index} class="musing musing-skeleton">
            <div class="musing-article">
              <p class="musing-time">
                <span class="skeleton-line" style={{ width: '5.5rem' }} />
              </p>
              <div class="musing-content">
                <span class="skeleton-line" style={{ width: '92%' }} />
                <span class="skeleton-line" style={{ width: index % 2 ? '64%' : '78%' }} />
                {index % 2 === 0 && <span class="skeleton-line" style={{ width: '41%' }} />}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

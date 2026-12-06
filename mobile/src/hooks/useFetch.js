import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import api, { getErrorMessage } from '../api/client';
import { cacheKey, isUnreachable, readCache, writeCache } from '../lib/offlineCache';
import { markOffline, markOnline } from '../lib/connectivity';

/**
 * GET helper. Re-fetches when `url` or `params` change, supports pull-to-refresh, and can
 * quietly reload whenever the screen comes back into view.
 * Returns the raw API body as `body` ({ data, pagination, summary, ... }).
 *
 * Offline: the last response is saved on the phone (lib/offlineCache). It is shown at once while
 * the server answers, and kept on screen when the server can't be reached; `stale` is then the
 * time it was saved. Pass `cache: false` for data that must never be shown out of date.
 */
export function useFetch(url, params, { enabled = true, refetchOnFocus = false, cache = true } = {}) {
  const [state, setState] = useState({ body: null, loading: Boolean(url && enabled), refreshing: false, error: null, stale: null });
  const paramsKey = JSON.stringify(params || {});
  const requestId = useRef(0);
  const loadedOnce = useRef(false);

  const load = useCallback(
    async ({ mode = 'load' } = {}) => {
      if (!url || !enabled) return;
      requestId.current += 1;
      const id = requestId.current;
      setState((s) => ({ ...s, loading: mode === 'load' && !s.body, refreshing: mode === 'refresh', error: mode === 'silent' ? s.error : null }));
      const key = cache ? cacheKey(url, JSON.parse(paramsKey)) : null;
      if (mode === 'load' && key) {
        const saved = await readCache(key);
        if (saved && id === requestId.current) setState((s) => (s.body ? s : { ...s, body: saved.body, loading: false, stale: saved.savedAt }));
      }
      try {
        const { data } = await api.get(url, { params: JSON.parse(paramsKey) });
        loadedOnce.current = true;
        markOnline();
        if (key) writeCache(key, data);
        if (id === requestId.current) setState({ body: data, loading: false, refreshing: false, error: null, stale: null });
      } catch (err) {
        const unreachable = isUnreachable(err);
        if (unreachable) markOffline();
        if (id !== requestId.current) return;
        // Server unreachable but saved data on screen: keep showing it, marked as saved data.
        setState((s) => (unreachable && s.body ? { ...s, loading: false, refreshing: false, error: null, stale: s.stale || new Date().toISOString() } : { ...s, loading: false, refreshing: false, error: getErrorMessage(err) }));
      }
    },
    [url, paramsKey, enabled, cache],
  );

  useEffect(() => {
    // Don't show the previous URL's data while a new location is loading, and
    // invalidate in-flight responses when the URL changes or the request clears.
    setState({ body: null, loading: Boolean(url && enabled), refreshing: false, error: null, stale: null });
    loadedOnce.current = false;
    load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      if (refetchOnFocus && loadedOnce.current) load({ mode: 'silent' });
    }, [refetchOnFocus, load]),
  );

  return {
    data: state.body?.data,
    body: state.body,
    pagination: state.body?.pagination,
    loading: state.loading,
    refreshing: state.refreshing,
    error: state.error,
    stale: state.stale,
    refetch: () => load({ mode: 'silent' }),
    refresh: () => load({ mode: 'refresh' }),
    setBody: (updater) => setState((s) => ({ ...s, body: typeof updater === 'function' ? updater(s.body) : updater })),
  };
}

/** Paginated list with "load more" for FlatList screens. */
export function usePagedList(url, params, { limit = 20, enabled = true, cache = true } = {}) {
  const [state, setState] = useState({ items: [], page: 0, totalPages: 1, total: 0, extra: null, loading: false, refreshing: false, error: null, stale: null });
  const paramsKey = JSON.stringify(params || {});
  const requestId = useRef(0);

  const fetchPage = useCallback(
    async (page, mode) => {
      if (!url || !enabled) return;
      requestId.current += 1;
      const id = requestId.current;
      setState((s) => ({ ...s, loading: mode !== 'refresh', refreshing: mode === 'refresh', error: null, ...(mode === 'reset' ? { items: [], page: 0, stale: null } : {}) }));
      // The first page is saved for offline use.
      const key = cache && page === 1 ? cacheKey(url, { ...JSON.parse(paramsKey), limit }) : null;
      const apply = (data, stale) => {
        const { data: items, pagination, success: _s, ...extra } = data;
        setState((s) => ({ items: page === 1 ? items : [...s.items, ...items], page, totalPages: stale ? 1 : pagination?.totalPages || 1, total: pagination?.total ?? items.length, extra, loading: false, refreshing: false, error: null, stale }));
      };
      if (key && mode === 'reset') {
        const saved = await readCache(key);
        if (saved && id === requestId.current) apply(saved.body, saved.savedAt);
      }
      try {
        const { data } = await api.get(url, { params: { ...JSON.parse(paramsKey), page, limit } });
        markOnline();
        if (key) writeCache(key, data);
        if (id !== requestId.current) return;
        const { data: items, pagination, success: _s, ...extra } = data;
        setState((s) => ({
          items: page === 1 ? items : [...s.items, ...items],
          page,
          totalPages: pagination?.totalPages || 1,
          total: pagination?.total ?? items.length,
          extra,
          loading: false,
          refreshing: false,
          error: null,
          stale: null,
        }));
      } catch (err) {
        const unreachable = isUnreachable(err);
        if (unreachable) markOffline();
        if (id !== requestId.current) return;
        setState((s) => (unreachable && page === 1 && s.items.length ? { ...s, loading: false, refreshing: false, error: null, stale: s.stale || new Date().toISOString() } : { ...s, loading: false, refreshing: false, error: getErrorMessage(err) }));
      }
    },
    [url, paramsKey, limit, enabled, cache],
  );

  useEffect(() => {
    fetchPage(1, 'reset');
  }, [fetchPage]);

  const hasMore = state.page < state.totalPages;
  return {
    ...state,
    hasMore,
    loadMore: () => {
      if (hasMore && !state.loading && !state.refreshing && !state.error) fetchPage(state.page + 1, 'more');
    },
    refresh: () => fetchPage(1, 'refresh'),
    retry: () => fetchPage(Math.max(1, state.page + (state.items.length ? 1 : 0)), state.items.length ? 'more' : 'reset'),
    setItems: (updater) => setState((s) => ({ ...s, items: typeof updater === 'function' ? updater(s.items) : updater })),
  };
}

export function useDebounce(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/** Public configuration (which integrations are on). Cached for the app session. */
let configPromise = null;
export function loadPublicConfig() {
  configPromise ??= api
    .get('/config')
    .then((r) => r.data.data)
    .catch(() => {
      configPromise = null;
      return null;
    });
  return configPromise;
}

export function usePublicConfig() {
  const [config, setConfig] = useState(null);
  useEffect(() => {
    let alive = true;
    loadPublicConfig().then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import api, { getErrorMessage } from '../services/api.js';

/**
 * GET helper: re-fetches whenever `url` or `params` change.
 * Returns the raw API body ({ data, pagination, ... }) so callers can read pagination/summary.
 */
export function useFetch(url, params, { enabled = true, keepPrevious = true } = {}) {
  const [state, setState] = useState({ body: null, loading: Boolean(url && enabled), error: null });
  const paramsKey = JSON.stringify(params || {});
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (!url || !enabled) return;
    requestId.current += 1;
    const id = requestId.current;
    setState((s) => ({ body: keepPrevious ? s.body : null, loading: true, error: null }));
    try {
      const { data } = await api.get(url, { params: JSON.parse(paramsKey) });
      if (id === requestId.current) setState({ body: data, loading: false, error: null });
    } catch (err) {
      if (id === requestId.current) setState((s) => ({ body: keepPrevious ? s.body : null, loading: false, error: getErrorMessage(err) }));
    }
  }, [url, paramsKey, enabled, keepPrevious]);

  useEffect(() => {
    load();
  }, [load]);

  return {
    data: state.body?.data,
    body: state.body,
    pagination: state.body?.pagination,
    loading: state.loading,
    error: state.error,
    refetch: load,
    setBody: (updater) => setState((s) => ({ ...s, body: typeof updater === 'function' ? updater(s.body) : updater })),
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

/** Shared public configuration (integrations, facilities list). Cached for the session. */
let configPromise = null;
export function usePublicConfig() {
  const [config, setConfig] = useState(null);
  useEffect(() => {
    configPromise ??= api.get('/config').then((r) => r.data.data).catch(() => null);
    let alive = true;
    configPromise.then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

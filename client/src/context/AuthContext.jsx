import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { onUnauthorized, tokenStore } from '../services/api.js';
import { clearAdsCache } from '../components/AdSlot.jsx';

const AuthContext = createContext(null);

export const homeFor = (role) => ({ librarian: '/librarian/dashboard', student: '/student/dashboard', admin: '/admin/libraries' })[role] || '/';

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, library: null, loading: Boolean(tokenStore.get()) });

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setState({ user: null, library: null, loading: false });
      return null;
    }
    try {
      const { data } = await api.get('/auth/me', { skipAuthRedirect: true });
      setState({ user: data.data.user, library: data.data.library, loading: false });
      return data.data;
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) tokenStore.clear();
      setState({ user: null, library: null, loading: false });
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    onUnauthorized(() => setState({ user: null, library: null, loading: false }));
  }, [refresh]);

  /** Called with the { token, user, library } payload returned by login/signup endpoints. */
  const signIn = useCallback(({ token, user, library }) => {
    tokenStore.set(token);
    clearAdsCache();
    setState({ user, library, loading: false });
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout', {}, { skipAuthRedirect: true });
    } catch {
      /* the token is discarded either way */
    }
    tokenStore.clear();
    clearAdsCache();
    setState({ user: null, library: null, loading: false });
  }, []);

  const updateUser = useCallback((user) => setState((s) => ({ ...s, user: { ...s.user, ...user } })), []);
  const updateLibrary = useCallback((library) => setState((s) => ({ ...s, library: { ...s.library, ...library } })), []);

  const value = useMemo(
    () => ({ ...state, signIn, signOut, refresh, updateUser, updateLibrary }),
    [state, signIn, signOut, refresh, updateUser, updateLibrary],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

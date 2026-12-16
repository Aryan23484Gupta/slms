import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { getAuthToken, onUnauthorized, setAuthToken } from '../api/client';
import { clearAdsCache } from '../lib/ads';
import { KEYS, storage } from '../lib/storage';
import { clearCache, isUnreachable, setCacheScope } from '../lib/offlineCache';
import { markOffline, markOnline, subscribeConnectivity, getConnectivity } from '../lib/connectivity';

const AuthContext = createContext(null);

/** Every role works in the app: students, librarians and platform admins. */
export const SUPPORTED_ROLES = ['student', 'librarian', 'admin'];
export const homeFor = (role) => (role === 'librarian' ? '/librarian' : role === 'student' ? '/student' : role === 'admin' ? '/admin' : '/');

// A small copy of the profile lets the app open offline (students can still show their QR code).
function slimProfile(user, library) {
  return {
    user: user && {
      _id: user._id,
      role: user.role,
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      memberNo: user.memberNo,
      avatar: user.avatar,
      membership: user.membership,
      library: user.library,
    },
    library: library && {
      _id: library._id,
      name: library.name,
      libraryId: library.libraryId,
      code: library.code,
      status: library.status,
      isActive: library.isActive,
      timezone: library.timezone,
      logo: library.logo,
    },
  };
}

const SIGNED_OUT = { user: null, library: null, loading: false, offline: false };

export function AuthProvider({ children }) {
  const [state, setState] = useState({ ...SIGNED_OUT, loading: true });

  const clearSession = useCallback(async () => {
    setAuthToken(null);
    setCacheScope(null);
    clearAdsCache();
    await Promise.all([storage.remove(KEYS.token), storage.remove(KEYS.profile), storage.remove(KEYS.qrPayload), clearCache()]);
    setState(SIGNED_OUT);
  }, []);

  const refresh = useCallback(async () => {
    if (!getAuthToken()) {
      setState(SIGNED_OUT);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me', { skipAuthRedirect: true });
      const { user, library } = data.data;
      if (!SUPPORTED_ROLES.includes(user?.role)) {
        await clearSession();
        return null;
      }
      setCacheScope(user._id);
      markOnline();
      setState({ user, library, loading: false, offline: false });
      storage.setJSON(KEYS.profile, slimProfile(user, library));
      return data.data;
    } catch (err) {
      const status = err.response?.status;
      if (status === 401 || status === 403) {
        await clearSession();
        return null;
      }
      // No connection (or the server is down or asleep): keep the saved session and work offline.
      if (isUnreachable(err)) markOffline();
      const cached = await storage.getJSON(KEYS.profile);
      if (cached?.user && SUPPORTED_ROLES.includes(cached.user.role)) {
        setCacheScope(cached.user._id);
        setState((s) => ({ user: s.user?._id === cached.user._id ? s.user : cached.user, library: s.library || cached.library, loading: false, offline: true }));
        return cached;
      }
      setState(SIGNED_OUT);
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const token = await storage.get(KEYS.token);
      if (!alive) return;
      setAuthToken(token);
      // Open straight away with the saved profile; the server check runs in the background
      // (a sleeping free server can take a minute to answer).
      const cached = token ? await storage.getJSON(KEYS.profile) : null;
      if (alive && cached?.user && SUPPORTED_ROLES.includes(cached.user.role)) {
        setCacheScope(cached.user._id);
        setState({ user: cached.user, library: cached.library, loading: false, offline: false });
      }
      await refresh();
    })();
    onUnauthorized(() => {
      clearSession();
    });
    return () => {
      alive = false;
    };
  }, [refresh, clearSession]);

  /** Called with the { token, user, library } payload returned by login/signup endpoints. */
  const signIn = useCallback(async ({ token, user, library }) => {
    setAuthToken(token);
    clearAdsCache();
    await storage.set(KEYS.token, token);
    await storage.setJSON(KEYS.profile, slimProfile(user, library));
    setCacheScope(user?._id);
    setState({ user, library, loading: false, offline: false });
  }, []);

  /** After a password change the server issues a new token (other devices are signed out). */
  const replaceToken = useCallback(async (token) => {
    setAuthToken(token);
    await storage.set(KEYS.token, token);
  }, []);

  const signOut = useCallback(
    async ({ allDevices = false } = {}) => {
      const pushToken = await storage.get(KEYS.pushToken);
      try {
        await api.post('/auth/logout', { allDevices, ...(pushToken ? { pushToken } : {}) }, { skipAuthRedirect: true, timeout: 8000 });
      } catch {
        /* the saved session is removed either way */
      }
      await storage.remove(KEYS.pushToken);
      await clearSession();
    },
    [clearSession],
  );

  // While offline: check again every 30 s, and as soon as any request reaches the server.
  useEffect(() => {
    if (!state.offline) return undefined;
    const timer = setInterval(() => refresh(), 30_000);
    const unsubscribe = subscribeConnectivity(() => {
      if (!getConnectivity().offline) refresh();
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, [state.offline, refresh]);

  const updateUser = useCallback((user) => setState((s) => ({ ...s, user: { ...s.user, ...user } })), []);
  const updateLibrary = useCallback((library) => setState((s) => ({ ...s, library: { ...s.library, ...library } })), []);

  const value = useMemo(
    () => ({ ...state, signIn, signOut, refresh, replaceToken, updateUser, updateLibrary }),
    [state, signIn, signOut, refresh, replaceToken, updateUser, updateLibrary],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

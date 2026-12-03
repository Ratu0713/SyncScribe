// frontend/src/context/AuthContext.jsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  TOKEN_KEY,
  getToken,
  getCachedUser,
  saveSession,
  saveUser,
  clearSession,
  onUnauthorized,
} from '../services/authStore';
import { setStoreScope } from '../services/treeStore';
import { fetchMe } from '../services/authService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Trust the saved login straight away, so the app opens even when offline
  const [user, setUser] = useState(() => {
    const cached = getToken() ? getCachedUser() : null;
    if (cached) setStoreScope(cached.id); // before anything renders for this user
    return cached;
  });

  // Any 401 (REST or WebSocket) means the session is over
  useEffect(() => onUnauthorized(() => setUser(null)), []);

  // Logged out in another tab? Log out here too
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === TOKEN_KEY && !e.newValue) setUser(null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Re-check the saved login in the background. Offline? Stay signed in.
  useEffect(() => {
    if (!getToken()) return;
    fetchMe()
      .then((fresh) => {
        if (!getToken()) return;
        saveUser(fresh);
        setUser((u) => (u && u.id === fresh.id ? fresh : u));
      })
      .catch(() => {}); // a 401 is handled for us; network errors are ignored
  }, []);

  const signIn = useCallback((token, nextUser) => {
    saveSession(token, nextUser);
    setStoreScope(nextUser.id);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, signIn, logout }), [user, signIn, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
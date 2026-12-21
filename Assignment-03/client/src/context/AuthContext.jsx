import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());     // false while an existing token is being checked

  const signOut = useCallback(() => { setToken(null); setUser(null); }, []);

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (!getToken()) return;
    api('/auth/me').then((d) => setUser(d.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, [signOut]);

  const finish = (d) => { setToken(d.token); setUser(d.user); return d.user; };
  const value = useMemo(() => ({
    user, ready, signOut,
    signIn: async (email, password) => finish(await api('/auth/login', { method: 'POST', body: { email, password } })),
    register: async (name, email, password) => finish(await api('/auth/register', { method: 'POST', body: { name, email, password } })),
  }), [user, ready, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

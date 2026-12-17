import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api';
import {
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  setStoredUser,
  clearStoredUser,
  setTabItem,
  removeTabItem,
  clearTabSession
} from '../utils/tabSession';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getAuthToken() || null);
  const [user, setUser] = useState(null);
  const [allUsers, setAllUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Load all users for quick demo role switcher
  const fetchAllUsers = async () => {
    try {
      const data = await api.auth.getUsers();
      setAllUsers(data.users || []);
    } catch (err) {
      console.error('Failed to load user roster:', err);
    }
  };

  // Initialize session or validate existing session on app boot (scoped per tab)
  useEffect(() => {
    const initAuth = async () => {
      const savedToken = getAuthToken();

      if (savedToken) {
        try {
          const res = await api.auth.getMe();
          if (res?.user) {
            setUser(res.user);
            setToken(savedToken);
            setSessionExpired(false);
            setStoredUser(res.user);
            await fetchAllUsers();
          } else {
            throw new Error('User not found');
          }
        } catch (err) {
          console.warn('Initial session validation failed (fresh request or server restart):', err);
          // When a server is freshly hosted or a fresh request is made with an invalid/expired token,
          // cleanly clear tab session and direct user to login home page without session expired modal.
          clearAuthToken();
          clearStoredUser();
          setToken(null);
          setUser(null);
          setAllUsers([]);
          setSessionExpired(false);
        }
      } else {
        // No saved token in this tab (fresh request / unauthenticated)
        clearAuthToken();
        clearStoredUser();
        setToken(null);
        setUser(null);
        setAllUsers([]);
        setSessionExpired(false);
      }

      setLoading(false);
    };
    initAuth();
  }, []);

  // Inactivity Timer (1 hour = 3600000 ms)
  // Only triggers when the application is actively open and an established session exists,
  // but the user is not interacting with it.
  const lastActivityRef = useRef(Date.now());

  useEffect(() => {
    let timeoutId;

    const expireSession = () => {
      console.warn('Session expired due to inactivity while application was open');
      clearAuthToken();
      setToken(null);
      setSessionExpired(true);
      window.dispatchEvent(new CustomEvent('session_expired'));
    };

    const resetTimer = () => {
      lastActivityRef.current = Date.now();
      clearTimeout(timeoutId);
      if (token && user && !loading) {
        timeoutId = setTimeout(expireSession, 3600000);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && token && user && !loading) {
        const inactiveDuration = Date.now() - lastActivityRef.current;
        if (inactiveDuration >= 3600000) {
          expireSession();
        } else {
          resetTimer();
        }
      }
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    const handleActivity = () => resetTimer();

    if (token && user && !loading) {
      events.forEach(event => window.addEventListener(event, handleActivity));
      document.addEventListener('visibilitychange', handleVisibilityChange);
      resetTimer(); // Initialize timer for the established active session
    }

    return () => {
      clearTimeout(timeoutId);
      events.forEach(event => window.removeEventListener(event, handleActivity));
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [token, user, loading]);

  // Keep AuthContext synchronized when HTTP 401 triggers a session_expired event
  useEffect(() => {
    const handleExternalSessionExpired = () => {
      clearAuthToken();
      setToken(null);
      setSessionExpired(true);
    };
    window.addEventListener('session_expired', handleExternalSessionExpired);
    return () => {
      window.removeEventListener('session_expired', handleExternalSessionExpired);
    };
  }, []);

  const loginAsDefaultPM = async () => {
    try {
      const res = await api.auth.login('alex.mercer@pulsepm.internal', 'password123');
      setAuthToken(res.token);
      setStoredUser(res.user);
      setTabItem('pmpulse_active_tab', 'other_workspaces');
      setToken(res.token);
      setUser(res.user);
      setSessionExpired(false);
    } catch (err) {
      console.error('Failed to login as default PM:', err);
    }
  };

  const switchUser = async (targetUserEmail) => {
    setLoading(true);
    try {
      const res = await api.auth.login(targetUserEmail, 'password123');
      setAuthToken(res.token);
      setStoredUser(res.user);
      removeTabItem('pmpulse_active_workspace');
      setTabItem(
        'pmpulse_active_tab',
        res.user?.user_type === 'pm'
          ? 'other_workspaces'
          : res.user?.user_type === 'superuser'
            ? 'superuser_hub'
            : res.user?.user_type === 'admin'
              ? 'admin_hub'
              : 'employee_dash'
      );
      setToken(res.token);
      setUser(res.user);
      setSessionExpired(false);
    } catch (err) {
      alert(`Could not switch user: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const login = async (email, password) => {
    const res = await api.auth.login(email, password);
    if (!res.requires_password_change) {
      setAuthToken(res.token);
      setStoredUser(res.user);
      if (res.user?.user_type === 'pm') {
        setTabItem('pmpulse_active_tab', 'other_workspaces');
      } else if (res.user?.user_type === 'superuser') {
        setTabItem('pmpulse_active_tab', 'superuser_hub');
      } else if (res.user?.user_type === 'admin') {
        setTabItem('pmpulse_active_tab', 'admin_hub');
      }
      setToken(res.token);
      setUser(res.user);
      setSessionExpired(false);
      fetchAllUsers();
    }
    return res;
  };

  const completeLogin = (tokenData, userData) => {
    setAuthToken(tokenData);
    setStoredUser(userData);
    if (userData?.user_type === 'pm') {
      setTabItem('pmpulse_active_tab', 'other_workspaces');
    } else if (userData?.user_type === 'superuser') {
      setTabItem('pmpulse_active_tab', 'superuser_hub');
    } else if (userData?.user_type === 'admin') {
      setTabItem('pmpulse_active_tab', 'admin_hub');
    }
    setToken(tokenData);
    setUser(userData);
    setSessionExpired(false);
    fetchAllUsers();
  };

  const logout = () => {
    clearTabSession();
    setToken(null);
    setUser(null);
    setAllUsers([]);
    setSessionExpired(false);
  };

  const updateUser = useCallback((newData) => {
    if (!newData || typeof newData !== 'object') return;
    let didChange = false;
    setUser(prev => {
      if (!prev) return null;
      const keys = Object.keys(newData);
      const hasDiff = keys.some(k => prev[k] !== newData[k]);
      if (!hasDiff) {
        return prev;
      }
      didChange = true;
      const updated = { ...prev, ...newData };
      setStoredUser(updated);
      return updated;
    });
    setAllUsers(prev => {
      const targetId = newData.id;
      let listChanged = false;
      const next = prev.map(u => {
        if ((targetId && u.id === targetId) || didChange) {
          const keys = Object.keys(newData);
          if (keys.some(k => u[k] !== newData[k])) {
            listChanged = true;
            return { ...u, ...newData };
          }
        }
        return u;
      });
      return listChanged ? next : prev;
    });
  }, []);

  return (
    <AuthContext.Provider value={{
      user,
      token,
      allUsers,
      loading,
      sessionExpired,
      setSessionExpired,
      login,
      completeLogin,
      logout,
      switchUser,
      updateUser,
      refreshUsers: fetchAllUsers,
      isPM: user?.user_type === 'pm'
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getStoredUser, clearAuthToken } from '../utils/tabSession';

export default function SessionReauthModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authenticating, setAuthenticating] = useState(false);
  const wasOpenRef = useRef(false);
  
  const { user, completeLogin, sessionExpired, logout } = useAuth();

  useEffect(() => {
    const handleSessionExpired = () => {
      // Only show modal if there is an active established user session
      if (!user) return;
      clearAuthToken();
      setIsOpen(true);
    };

    window.addEventListener('session_expired', handleSessionExpired);
    return () => {
      window.removeEventListener('session_expired', handleSessionExpired);
    };
  }, [user]);

  useEffect(() => {
    if (!sessionExpired) {
      setIsOpen(false);
    } else if (user) {
      setIsOpen(true);
    }
  }, [sessionExpired, user]);

  const isModalOpen = (isOpen || sessionExpired) && !!user;

  // Initialize email and clear stale password/errors only once when transitioning closed -> open
  useEffect(() => {
    if (isModalOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setAuthError('');
      setPassword('');
      const storedUser = getStoredUser();
      const finalEmail = user?.email || storedUser?.email || '';
      if (finalEmail) {
        setEmail(finalEmail);
      }
    } else if (!isModalOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      setAuthError('');
      setPassword('');
    }
  }, [isModalOpen, user?.email]);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setAuthenticating(true);
    setAuthError('');
    
    const cleanEmail = email ? email.trim().toLowerCase() : '';

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password })
      });
      const data = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setAuthError("Invalid email or password!");
        } else if (response.status === 400) {
          setAuthError(data.error || data.message || "Email and password are required.");
        } else {
          setAuthError(data.error || data.message || "An error occurred during re-authentication.");
        }
        return; // Stop execution
      }

      completeLogin(data.token, data.user);
      setIsOpen(false);
    } catch (err) {
      console.error("Login request failed:", err);
      if (err.message === 'Failed to fetch') {
        setAuthError("Unable to connect to the server. Please check your network connection.");
      } else {
        setAuthError(err.message || "Invalid email or password!");
      }
    } finally {
      setAuthenticating(false);
    }
  };

  if (!isModalOpen) return null;

  return (
    <div
      className="fixed inset-0 w-screen h-screen z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
    >
      <div
        className="w-full max-w-sm rounded-2xl p-8 border shadow-2xl space-y-6 animate-fade-up bg-white dark:bg-slate-900 border-slate-200 dark:border-white/5"
      >
        <div className="text-center">
          <div className="w-12 h-12 rounded-full mx-auto flex items-center justify-center mb-4" style={{ background: 'var(--accent-gold)' }}>
            <ShieldCheck className="w-6 h-6 text-[#161410]" />
          </div>
          <h3 className="text-xl font-bold mb-2" style={{ color: 'var(--color-text-1)' }}>
            Session Expired
          </h3>
          <p className="text-sm" style={{ color: 'var(--color-text-3)' }}>
            Your session has timed out. Please enter your credentials to resume your work.
          </p>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-4">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enterprise Email"
            disabled={authenticating}
            className="w-full px-4 py-3 rounded-xl focus:outline-none focus:border-[#eeb20d] focus:ring-1 focus:ring-[#eeb20d] transition-all bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            disabled={authenticating}
            className="w-full px-4 py-3 rounded-xl focus:outline-none focus:border-[#eeb20d] focus:ring-1 focus:ring-[#eeb20d] transition-all bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
          
          {authError && <p className="text-red-400 text-sm font-semibold text-center">{authError}</p>}

          <button
            type="submit"
            disabled={authenticating}
            className="w-full py-3 rounded-xl font-bold transition-all bg-[#eeb20d] hover:bg-[#f2b50d] text-[#161410] disabled:opacity-50"
          >
            {authenticating ? 'Authenticating...' : 'Resume Session'}
          </button>

          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                logout();
              }}
              className="text-xs text-slate-400 hover:text-slate-200 transition-colors underline"
            >
              Sign in with a different account
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ShieldAlert, X } from 'lucide-react';
import { api } from '../services/api';

/**
 * Verify live organization analytics availability before opening restricted views
 * (Sprint History / Executive Deck) so Admin status toggles take effect immediately.
 */
export async function verifyOrgAnalyticsAccess(user, updateUser) {
  const currentStatus = String(user?.organization_status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active';
  try {
    const res = await api.auth.getMe();
    const freshUser = res?.user;
    if (freshUser) {
      const nextStatus = String(freshUser.organization_status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active';
      if (typeof updateUser === 'function' && nextStatus !== currentStatus) {
        updateUser({ organization_status: nextStatus });
      }
      return nextStatus !== 'inactive';
    }
  } catch {
    // Fall back gracefully to current session user organization_status on transient failure
  }
  return currentStatus !== 'inactive';
}

/**
 * Top-right slide-in (right -> left) notification toast styled with the app's
 * main background color (--color-bg) and red access-denied border/iconography.
 */
export default function AccessDeniedToast({ toast, onDismiss, durationMs = 5000 }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      onDismiss?.();
    }, durationMs);
    return () => clearTimeout(timer);
  }, [toast, durationMs, onDismiss]);

  if (!toast) return null;

  return createPortal(
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-5 right-5 z-[10050] max-w-sm w-[calc(100vw-2.5rem)] animate-toast-slide-in pointer-events-auto"
    >
      <div
        className="rounded-xl border border-red-500/75 border-l-4 border-l-red-500 shadow-2xl px-4 py-3.5 flex items-start gap-3"
        style={{ background: 'var(--color-bg)' }}
      >
        <div className="p-1.5 rounded-lg bg-red-500/15 text-red-500 flex-shrink-0 mt-0.5">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-extrabold uppercase tracking-wide text-red-500">
            {toast.title || 'Access Denied by Admin'}
          </div>
          <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--color-text-2)' }}>
            {toast.message || 'This analytics feature is currently disabled by your organization administrator.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onDismiss?.()}
          className="text-red-400 hover:text-red-500 p-0.5 rounded transition-colors cursor-pointer flex-shrink-0"
          aria-label="Dismiss alert"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>,
    document.body
  );
}

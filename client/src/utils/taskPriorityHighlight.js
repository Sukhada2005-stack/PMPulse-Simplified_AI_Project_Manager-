const HIGH_PRIORITIES = new Set(['highest', 'critical', 'high']);
const DONE_STATUSES = new Set(['done', 'completed', 'remove', 'archived', 'closed', 'finished']);
const COMPLETED_RECORD_STATUSES = new Set(['done', 'completed', 'complete']);

/**
 * Parse task due date values (ISO strings, DD/MM/YYYY, DD-MM-YYYY, month names, or Excel serial numbers)
 * into a local-midnight Date instance, or null if missing/invalid.
 */
export const parseTaskDueDate = (val) => {
  if (!val || val === '—' || val === '-') return null;

  if (typeof val === 'number') {
    if (val > 25000 && val < 60000) {
      const dt = new Date((val - 25569) * 86400 * 1000);
      dt.setHours(0, 0, 0, 0);
      return dt;
    }
    const dt = new Date(val);
    if (isNaN(dt.getTime())) return null;
    dt.setHours(0, 0, 0, 0);
    return dt;
  }

  const s = String(val).trim();
  if (!s) return null;

  if (!isNaN(Number(s)) && Number(s) > 25000 && Number(s) < 60000) {
    const dt = new Date((Number(s) - 25569) * 86400 * 1000);
    dt.setHours(0, 0, 0, 0);
    return dt;
  }

  const isoParts = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:$|T|\s)/);
  if (isoParts) {
    const year = parseInt(isoParts[1], 10);
    const month = parseInt(isoParts[2], 10) - 1;
    const day = parseInt(isoParts[3], 10);
    const dt = new Date(year, month, day);
    dt.setHours(0, 0, 0, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dmyParts = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyParts) {
    const day = parseInt(dmyParts[1], 10);
    const month = parseInt(dmyParts[2], 10) - 1;
    const year = parseInt(dmyParts[3], 10);
    const dt = new Date(year, month, day);
    dt.setHours(0, 0, 0, 0);
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(s.replace(/Sept/i, 'Sep'));
  if (isNaN(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  return dt;
};

/**
 * Determine highlight state for a task:
 * 'completed-done' (when highlightDone is enabled and status is Done/Completed),
 * 'overdue-high', 'active-high', or null.
 */
export const getPriorityHighlightState = (priority, dueDate, status, { highlightDone = false } = {}) => {
  const normStatus = String(status || '').trim().toLowerCase();
  if (highlightDone && COMPLETED_RECORD_STATUSES.has(normStatus)) {
    return 'completed-done';
  }

  const normPriority = String(priority || '').trim().toLowerCase();
  if (!HIGH_PRIORITIES.has(normPriority)) return null;

  const isDone = DONE_STATUSES.has(normStatus);

  const parsedDue = parseTaskDueDate(dueDate);
  if (parsedDue && !isDone) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (parsedDue < today) {
      return 'overdue-high';
    }
  }

  return 'active-high';
};

/**
 * Return Tailwind classes for transparent green (completed Done tasks in Overall Tasks),
 * transparent red (overdue Highest/Critical/High), or transparent goldenish-yellow (non-overdue Highest/Critical/High).
 */
export const getPrioritySurfaceClasses = (priority, dueDate, status, variant = 'row', isSelected = false, options = {}) => {
  const state = getPriorityHighlightState(priority, dueDate, status, options);

  if (variant === 'card') {
    if (state === 'overdue-high') {
      return 'bg-red-500/10 dark:bg-red-500/15 border-red-400/40 dark:border-red-500/35 hover:bg-red-500/15 dark:hover:bg-red-500/20 hover:border-red-500/60 dark:hover:border-red-400/60';
    }
    if (state === 'active-high') {
      return 'bg-amber-400/15 dark:bg-amber-400/15 border-amber-400/40 dark:border-amber-400/35 hover:bg-amber-400/20 dark:hover:bg-amber-400/20 hover:border-amber-500/60 dark:hover:border-amber-400/60';
    }
    return 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600';
  }

  if (state === 'completed-done') {
    return isSelected
      ? 'bg-emerald-500/20 dark:bg-emerald-500/25 hover:bg-emerald-500/25 dark:hover:bg-emerald-500/30'
      : 'bg-emerald-500/10 dark:bg-emerald-500/15 hover:bg-emerald-500/15 dark:hover:bg-emerald-500/20';
  }
  if (state === 'overdue-high') {
    return isSelected
      ? 'bg-red-500/20 dark:bg-red-500/25 hover:bg-red-500/25 dark:hover:bg-red-500/30'
      : 'bg-red-500/10 dark:bg-red-500/15 hover:bg-red-500/15 dark:hover:bg-red-500/20';
  }
  if (state === 'active-high') {
    return isSelected
      ? 'bg-amber-400/25 dark:bg-amber-400/25 hover:bg-amber-400/30 dark:hover:bg-amber-400/30'
      : 'bg-amber-400/15 dark:bg-amber-400/15 hover:bg-amber-400/20 dark:hover:bg-amber-400/20';
  }
  return isSelected
    ? 'bg-yellow-500/10 dark:bg-yellow-500/20 hover:bg-yellow-500/15 dark:hover:bg-yellow-500/25'
    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50';
};

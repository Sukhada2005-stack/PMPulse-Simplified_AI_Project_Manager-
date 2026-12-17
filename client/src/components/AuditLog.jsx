import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  ScrollText,
  Search,
  Download,
  RefreshCw,
  Calendar,
  User,
  Filter,
  X,
  Lock,
  Loader2,
  ChevronDown,
  ArrowRight,
  Clock,
  Target,
  ShieldAlert,
} from 'lucide-react';
import { verifyOrgAnalyticsAccess } from './AccessDeniedToast';

const PAGE_SIZE = 25;

const formatAuditTimestamp = (val) => {
  if (!val) return '—';
  const raw = String(val).trim();
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const dt = new Date(isoCandidate);
  if (isNaN(dt.getTime())) return raw;

  const datePart = dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
};

const getActionBadgeStyle = (category) => {
  const norm = String(category || '').toLowerCase();
  if (norm === 'created') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30';
  }
  if (norm === 'updated') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30';
  }
  return 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30';
};

const getActorRoleBadgeStyle = (role) => {
  const norm = String(role || '').toLowerCase();
  if (norm === 'superuser') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30';
  }
  if (norm === 'pm') {
    return 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30';
  }
  return 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border border-purple-500/30';
};

const escapeCsvField = (value) => {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const AUDIT_FIELD_LABELS = {
  status: 'status',
  'full name': 'full name',
  name: 'full name',
  email: 'work email',
  'role title': 'designation',
  designation: 'designation',
  'job type': 'job type',
  salary: 'salary',
  'home town': 'hometown',
  hometown: 'hometown',
  dob: 'date of birth',
  gmailid: 'Gmail ID',
};

const EMPTY_VALUE_TOKENS = new Set(['', 'null', 'not set', '—', '-']);

const formatAuditFieldLabel = (field) => {
  const raw = String(field || '').trim();
  if (!raw) return 'field';
  return AUDIT_FIELD_LABELS[raw.toLowerCase()] || raw.toLowerCase();
};

const formatAuditFieldValue = (field, value) => {
  if (value === null || value === undefined) return '"not set"';
  const raw = String(value).trim();
  const lower = raw.toLowerCase();
  if (EMPTY_VALUE_TOKENS.has(lower)) return '"not set"';
  if (String(field || '').trim().toLowerCase() === 'status') {
    if (lower === 'active') return '"Active"';
    if (lower === 'inactive') return '"Inactive"';
  }
  return `"${raw}"`;
};

const formatPossessive = (name) => {
  const trimmed = String(name || 'Project Manager').trim();
  return /[sS]$/.test(trimmed) ? `${trimmed}'` : `${trimmed}'s`;
};

const joinEnglishClauses = (clauses) => {
  if (clauses.length === 0) return '';
  if (clauses.length === 1) return clauses[0];
  if (clauses.length === 2) return `${clauses[0]} and ${clauses[1]}`;
  return `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}`;
};

const formatAuditRowSummary = (row) => {
  if (!row) return '';
  const actorName = String(row.actor_name || 'System').trim();
  const actorRole = String(row.actor_role || 'Superuser').trim();
  const actorLabel = `${actorName} (${actorRole})`;
  const changes = row.details?.changes;

  if (row.action_type === 'PM_UPDATED' && Array.isArray(changes) && changes.length > 0) {
    const pmName = String(row.target_name || 'Project Manager').trim();
    if (changes.length === 1) {
      const chg = changes[0];
      const fieldName = formatAuditFieldLabel(chg.field);
      const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
      const newVal = formatAuditFieldValue(chg.field, chg.newValue);
      const verb = fieldName === 'status' ? 'changed' : 'updated';
      return `${actorLabel} ${verb} Project Manager ${formatPossessive(pmName)} ${fieldName} from ${oldVal} to ${newVal}.`;
    }
    const clauses = changes.map((chg) => {
      const fieldName = formatAuditFieldLabel(chg.field);
      const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
      const newVal = formatAuditFieldValue(chg.field, chg.newValue);
      return `${fieldName} from ${oldVal} to ${newVal}`;
    });
    return `${actorLabel} updated Project Manager ${pmName} by changing ${joinEnglishClauses(clauses)}.`;
  }

  const rawSummary = String(row.summary || '').trim();
  if (rawSummary.endsWith('.')) return rawSummary;

  const targetName = String(row.target_name || '').trim();
  const projectTitle = String(row.details?.project_title || row.details?.title || targetName || 'Untitled Project').trim();
  const memberName = String(row.details?.member_name || targetName.split('•')[0] || 'Member').trim();

  switch (row.action_type) {
    case 'PM_CREATED':
      return `${actorLabel} created a new Project Manager profile for ${targetName || 'Project Manager'}.`;
    case 'PM_REMOVED':
      return `${actorLabel} permanently removed Project Manager ${targetName || 'Project Manager'} from the organization.`;
    case 'MEMBER_ADDED':
      return `${actorLabel} added ${memberName} to the project "${projectTitle}".`;
    case 'MEMBER_REMOVED':
      return `${actorLabel} removed ${memberName} from the project "${projectTitle}".`;
    case 'PROJECT_DELETED':
      return `${actorLabel} permanently deleted the project "${projectTitle}".`;
    default:
      return rawSummary ? (rawSummary.endsWith('.') ? rawSummary : `${rawSummary}.`) : `${actorLabel} performed an action.`;
  }
};

const formatDetailKey = (key) => {
  return String(key)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

export default function AuditLog() {
  const { user, updateUser } = useAuth();
  const isSuperuser = user?.user_type === 'superuser';
  const isPM = user?.user_type === 'pm';
  const userRef = useRef(user);
  const updateUserRef = useRef(updateUser);
  userRef.current = user;
  updateUserRef.current = updateUser;
  const [isSuperuserAuditBlocked, setIsSuperuserAuditBlocked] = useState(
    () => isSuperuser && String(user?.organization_status || 'active').toLowerCase() === 'inactive'
  );
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [actors, setActors] = useState([]);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedActor, setSelectedActor] = useState('all');
  const [selectedAction, setSelectedAction] = useState('all');

  // Detail modal
  const [selectedLog, setSelectedLog] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [search]);

  const buildQueryParams = useCallback(
    (offsetVal = 0, exportAll = false) => ({
      search: debouncedSearch,
      date: selectedDate,
      actor: selectedActor !== 'all' ? selectedActor : '',
      action: selectedAction !== 'all' ? selectedAction : '',
      limit: PAGE_SIZE,
      offset: offsetVal,
      exportAll: exportAll ? 'true' : undefined,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
    }),
    [debouncedSearch, selectedDate, selectedActor, selectedAction]
  );

  const fetchInitialLogs = useCallback(async () => {
    try {
      setLoading(true);
      if (isSuperuser) {
        const allowed = await verifyOrgAnalyticsAccess(userRef.current, updateUserRef.current);
        if (!allowed) {
          setIsSuperuserAuditBlocked(true);
          setLogs([]);
          setTotal(0);
          setHasMore(false);
          setActors([]);
          return;
        }
        setIsSuperuserAuditBlocked(false);
      }
      const res = await api.auditLogs.getAll(buildQueryParams(0, false));
      setLogs(res.logs || []);
      setTotal(res.total || 0);
      setHasMore(Boolean(res.hasMore));
      if (Array.isArray(res.actors)) {
        setActors(res.actors);
      }
    } catch (err) {
      if (isSuperuser && String(err?.message || '').toLowerCase().includes('access denied')) {
        setIsSuperuserAuditBlocked(true);
        setLogs([]);
        setTotal(0);
      } else {
        console.error('Failed to fetch audit logs:', err);
      }
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, isSuperuser, user?.id]);

  useEffect(() => {
    fetchInitialLogs();
  }, [fetchInitialLogs]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    try {
      setLoadingMore(true);
      const res = await api.auditLogs.getAll(buildQueryParams(logs.length, false));
      setLogs((prev) => [...prev, ...(res.logs || [])]);
      setTotal(res.total || 0);
      setHasMore(Boolean(res.hasMore));
    } catch (err) {
      console.error('Failed to load older audit logs:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await api.auditLogs.getAll(buildQueryParams(0, true));
      const rows = res.logs || [];

      const headers = ['Timestamp', 'Actor', 'Role', 'Action', 'Target Type', 'Target', 'Summary', 'Details'];
      const csvLines = [
        headers.map(escapeCsvField).join(','),
        ...rows.map((row) =>
          [
            formatAuditTimestamp(row.created_at),
            row.actor_name,
            row.actor_role,
            row.action_label,
            row.target_type,
            row.target_name,
            formatAuditRowSummary(row),
            row.details ? JSON.stringify(row.details) : '',
          ]
            .map(escapeCsvField)
            .join(',')
        ),
      ];

      const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const todayStamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute('download', `pulsepm-audit-log-${todayStamp}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Failed to export CSV: ${err.message}`);
    } finally {
      setExporting(false);
    }
  };

  const hasActiveFilters = Boolean(
    search.trim() || selectedDate || selectedActor !== 'all' || selectedAction !== 'all'
  );

  const handleClearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setSelectedDate('');
    setSelectedActor('all');
    setSelectedAction('all');
  };

  useEffect(() => {
    if (selectedLog) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedLog]);

  return (
    <div className="relative space-y-6 animate-fade-up">
      <div className={isSuperuserAuditBlocked ? 'space-y-6 blur-md pointer-events-none select-none opacity-60 transition-all' : 'space-y-6'}>
      {/* Header Card matching Organization Workforce aesthetic */}
      <div
        className="jira-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]">
            <ScrollText className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                Audit Log
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <Lock className="w-3 h-3 text-[var(--accent-gold)]" />
                <span>Immutable</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isSuperuser
                ? 'Permanent activity record tracking who did what and when across Superusers, Project Managers, projects, tasks, and Contributors'
                : isPM
                  ? 'Permanent activity record tracking who did what and when across your projects, tasks, workforce, and Contributor daily logs'
                  : 'Personal activity trail tracking your daily work logs, blocker reports, task updates, and document changes'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={fetchInitialLogs}
            disabled={loading}
            className="btn-secondary flex items-center gap-2 text-xs font-semibold cursor-pointer"
            title="Refresh audit log entries"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting || total === 0}
            className="btn-primary flex items-center gap-2 font-semibold disabled:opacity-50 cursor-pointer"
            title="Export filtered audit entries as CSV"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* Filters & 5-Column Audit Log Table Card */}
      <div
        className="jira-card p-5 space-y-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        {/* Filter Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap flex-1">
            {/* Search Box */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, target, summary..."
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md py-2 pr-4 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 transition-all text-slate-900 dark:text-slate-100 placeholder-slate-500 dark:placeholder-slate-400"
                style={{ paddingLeft: '2.5rem' }}
              />
            </div>

            {/* Date Filter */}
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Filter by date"
                className="bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md py-2 pr-3 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-yellow-500 cursor-pointer"
                style={{ paddingLeft: '2.15rem' }}
              />
            </div>

            {/* Actor Filter */}
            <div className="relative">
              <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedActor}
                onChange={(e) => setSelectedActor(e.target.value)}
                aria-label="Filter by actor"
                className="bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md py-2 pr-7 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-yellow-500 cursor-pointer"
                style={{ paddingLeft: '2.15rem' }}
              >
                <option value="all">All Actors</option>
                {actors.map((actorName) => (
                  <option key={actorName} value={actorName}>
                    {actorName}
                  </option>
                ))}
              </select>
            </div>

            {/* Action Filter */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={selectedAction}
                onChange={(e) => setSelectedAction(e.target.value)}
                aria-label="Filter by action"
                className="bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md py-2 pr-7 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-yellow-500 cursor-pointer"
                style={{ paddingLeft: '2.15rem' }}
              >
                <option value="all">All Actions</option>
                <option value="created">Created / Added</option>
                <option value="updated">Updated</option>
                <option value="deleted">Deleted / Removed</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 border border-rose-200 dark:border-rose-800/40 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear filters</span>
              </button>
            )}
          </div>

          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
            Showing <strong style={{ color: 'var(--color-text-1)' }}>{logs.length}</strong> of {total} entries
          </div>
        </div>

        {/* 5-Column Audit Log Table (same slick styling as Organization Workforce) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700/60 overflow-hidden">
          <table className="w-full table-fixed text-xs text-left border-collapse">
            <thead>
              <tr
                className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                style={{ background: 'var(--table-th-bg)' }}
              >
                <th className="px-3.5 py-3 w-[17%]">Timestamp</th>
                <th className="px-3.5 py-3 w-[20%]">Actor</th>
                <th className="px-3.5 py-3 w-[11%]">Action</th>
                <th className="px-3.5 py-3 w-[21%]">Target</th>
                <th className="px-3.5 py-3 w-[31%]">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[var(--accent-gold)]" />
                    <span>Loading audit trail...</span>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center text-slate-500 dark:text-slate-400">
                    <ScrollText className="w-7 h-7 mx-auto mb-2 opacity-40" />
                    <p className="font-semibold text-sm" style={{ color: 'var(--color-text-2)' }}>
                      {hasActiveFilters ? 'No audit entries match the active filters.' : 'No audit events recorded yet.'}
                    </p>
                    <p className="text-xs mt-1">
                      {isSuperuser || isPM
                        ? 'Actions such as creating, editing, or removing PMs, changing project members, and deleting projects are logged automatically.'
                        : 'Your daily logs, blocker reports, task updates, and profile changes are recorded automatically.'}
                    </p>
                  </td>
                </tr>
              ) : (
                logs.map((row) => {
                  const formattedTime = formatAuditTimestamp(row.created_at);
                  const actionCls = getActionBadgeStyle(row.action_category);
                  const actorRoleCls = getActorRoleBadgeStyle(row.actor_role);

                  return (
                    <tr
                      key={row.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedLog(row)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedLog(row);
                        }
                      }}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition-colors cursor-pointer group"
                      title="Click to inspect full audit details"
                    >
                      {/* Timestamp */}
                      <td className="px-3.5 py-3 align-middle font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{formattedTime}</span>
                        </div>
                      </td>

                      {/* Actor + Role Badge */}
                      <td className="px-3.5 py-3 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-[11px] uppercase shrink-0"
                            style={{
                              background: 'rgba(245, 158, 11, 0.14)',
                              color: 'var(--accent-gold)',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                            }}
                          >
                            {(row.actor_name || '?').trim().charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[130px]" title={row.actor_name}>
                              {row.actor_name}
                            </span>
                            <span className={`lozenge text-[10px] py-0.5 px-1.5 shrink-0 ${actorRoleCls}`}>
                              {row.actor_role}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Action Coloured Pill */}
                      <td className="px-3.5 py-3 align-middle">
                        <span className={`lozenge text-[10px] py-0.5 px-2.5 font-bold uppercase tracking-wide ${actionCls}`}>
                          {row.action_label}
                        </span>
                      </td>

                      {/* Target */}
                      <td className="px-3.5 py-3 align-middle min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={row.target_name}>
                          {row.target_name}
                        </div>
                        <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mt-0.5">
                          {row.target_type}
                        </div>
                      </td>

                      {/* Summary */}
                      <td className="px-3.5 py-3 align-middle">
                        <p
                          className="text-slate-700 dark:text-slate-300 leading-snug line-clamp-2 group-hover:text-[var(--color-text-1)] transition-colors"
                          title={formatAuditRowSummary(row)}
                        >
                          {formatAuditRowSummary(row)}
                        </p>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Load More Pagination Bar */}
        {hasMore && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="btn-secondary px-5 py-2 text-xs font-semibold flex items-center gap-2 hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingMore ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>{loadingMore ? 'Loading older entries...' : 'Load more'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Audit Entry Full Detail Popup Modal */}
      {selectedLog && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => e.target === e.currentTarget && setSelectedLog(null)}
        >
          <div
            className="jira-card w-full max-w-2xl p-6 space-y-5 relative shadow-2xl border max-h-[90vh] overflow-y-auto"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-700/60 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]">
                  <ScrollText className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold" style={{ color: 'var(--color-text-1)' }}>
                    Audit Record #{selectedLog.id}
                  </h2>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {formatAuditTimestamp(selectedLog.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-md transition-colors cursor-pointer"
                aria-label="Close audit detail popup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Full Readable Event Sentence */}
            <div
              className="p-4 rounded-xl border text-sm font-medium leading-relaxed"
              style={{
                background: 'var(--color-neutral-bg)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-text-1)',
              }}
            >
              {formatAuditRowSummary(selectedLog).replace(/\.$/, '')} on {formatAuditTimestamp(selectedLog.created_at)}.
            </div>

            {/* Actor / Action / Target Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div
                className="p-3.5 rounded-lg border space-y-1"
                style={{ background: 'var(--color-neutral-bg)', borderColor: 'var(--color-border)' }}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Actor
                </span>
                <div className="font-semibold flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--color-text-1)' }}>
                  <span>{selectedLog.actor_name}</span>
                  <span className={`lozenge text-[10px] py-0.5 px-1.5 ${getActorRoleBadgeStyle(selectedLog.actor_role)}`}>
                    {selectedLog.actor_role}
                  </span>
                </div>
              </div>

              <div
                className="p-3.5 rounded-lg border space-y-1"
                style={{ background: 'var(--color-neutral-bg)', borderColor: 'var(--color-border)' }}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Action
                </span>
                <div>
                  <span className={`lozenge text-[10px] py-0.5 px-2.5 font-bold uppercase ${getActionBadgeStyle(selectedLog.action_category)}`}>
                    {selectedLog.action_label}
                  </span>
                </div>
              </div>

              <div
                className="p-3.5 rounded-lg border space-y-1"
                style={{ background: 'var(--color-neutral-bg)', borderColor: 'var(--color-border)' }}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Target className="w-3 h-3" />
                  <span>Target ({selectedLog.target_type})</span>
                </span>
                <div className="font-semibold break-words" style={{ color: 'var(--color-text-1)' }}>
                  {selectedLog.target_name}
                </div>
              </div>
            </div>

            {/* Old -> New Change Comparison Table (when edit changes exist) */}
            {Array.isArray(selectedLog.details?.changes) && selectedLog.details.changes.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Modified Fields (Old vs. New Value)
                </h3>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr
                        className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                        style={{ background: 'var(--table-th-bg)' }}
                      >
                        <th className="px-3.5 py-2.5">Field</th>
                        <th className="px-3.5 py-2.5">Old Value</th>
                        <th className="px-3.5 py-2.5 w-8 text-center"></th>
                        <th className="px-3.5 py-2.5">New Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {selectedLog.details.changes.map((chg, idx) => (
                        <tr key={`${chg.field}-${idx}`}>
                          <td className="px-3.5 py-2.5 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                            {chg.field}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-rose-600 dark:text-rose-400">
                            {chg.oldValue !== null && chg.oldValue !== undefined && chg.oldValue !== '' ? String(chg.oldValue) : '—'}
                          </td>
                          <td className="px-1 py-2.5 text-center text-slate-400">
                            <ArrowRight className="w-3.5 h-3.5 inline" />
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-emerald-600 dark:text-emerald-400">
                            {chg.newValue !== null && chg.newValue !== undefined && chg.newValue !== '' ? String(chg.newValue) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Additional Context Snapshot */}
            {selectedLog.details && (
              (() => {
                const extraEntries = Object.entries(selectedLog.details).filter(([k]) => k !== 'changes');
                if (extraEntries.length === 0) return null;
                return (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Recorded Context &amp; Snapshot Details
                    </h3>
                    <div
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-lg border text-xs"
                      style={{ background: 'var(--color-neutral-bg)', borderColor: 'var(--color-border)' }}
                    >
                      {extraEntries.map(([key, val]) => (
                        <div key={key} className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {formatDetailKey(key)}
                          </span>
                          <span className="font-mono text-xs break-all" style={{ color: 'var(--color-text-1)' }}>
                            {val !== null && val !== undefined && val !== '' ? String(val) : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            )}

            {/* Read-only Footer */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Lock className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                <span>Permanent read-only entry — cannot be edited or deleted.</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="btn-secondary text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      </div>

      {/* Centered Access Denied Modal over Blurred Audit Logs for Superuser when Org is Inactive */}
      {isSuperuserAuditBlocked && createPortal(
        <div
          className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-access-denied-title"
        >
          <div
            className="w-full max-w-md jira-card p-6 border border-red-500/40 shadow-2xl space-y-4 text-center animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            <div className="mx-auto w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/30 text-red-500 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-red-500/15 text-red-500 border border-red-500/30">
                <Lock className="w-3 h-3" />
                Access Denied by Admin
              </span>
              <h2
                id="audit-access-denied-title"
                className="text-lg font-extrabold tracking-tight"
                style={{ color: 'var(--color-text-1)' }}
              >
                Audit Log Tracking Disabled
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-2)' }}>
                Due to access denial by the Platform Admin, your organization workspace is currently set to <strong>Inactive</strong>. The Superuser cannot view or track Audit Logs until the workspace is re-activated.
              </p>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

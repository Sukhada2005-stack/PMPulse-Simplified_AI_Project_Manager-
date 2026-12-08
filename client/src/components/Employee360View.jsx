import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../services/api';
import {
  User,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Search,
  ShieldCheck,
  Layers,
  ArrowLeft,
  FolderGit2,
  Zap,
  Target,
  FileText,
  Check,
  X,
  Filter,
  Loader2,
  CheckSquare
} from 'lucide-react';
import LogDetailModal from './LogDetailModal';

const formatDateISO = (d) => {
  if (!d) return '';
  const date = (d instanceof Date) ? d : new Date(d);
  if (isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getDefaultSprintWindow = () => {
  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 86400000);
  const fallback = {
    start: formatDateISO(fourteenDaysAgo),
    end: formatDateISO(now),
    label: 'Last 14 Days'
  };

  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('pmpulse_sprintConfig_')) {
        const parsed = JSON.parse(window.localStorage.getItem(k) || 'null');
        if (parsed && !parsed.isCompleted && (parsed.startDateISO || parsed.start) && (parsed.endDateISO || parsed.end)) {
          const s = parsed.startDateISO || formatDateISO(String(parsed.start).replace(/Sept/i, 'Sep'));
          const e = parsed.endDateISO || formatDateISO(String(parsed.end).replace(/Sept/i, 'Sep'));
          if (s && e) {
            return {
              start: s,
              end: e,
              label: `${parsed.start || s} — ${parsed.end || e}`
            };
          }
        }
      }
    }
  } catch {
    // Ignore localStorage parsing errors
  }

  return fallback;
};

export default function Employee360View({ employeeId, onSelectEmployee, onBack }) {
  const parsedPropId = employeeId !== null && employeeId !== undefined && employeeId !== ''
    ? parseInt(employeeId, 10)
    : null;
  const normalizedPropId = Number.isNaN(parsedPropId) ? null : parsedPropId;

  // Contributor directory & client-side cache
  const [employees, setEmployees] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [contributorSearch, setContributorSearch] = useState('');
  const [selectedId, setSelectedId] = useState(normalizedPropId);

  // Cached per-contributor project lists & onboarding dates
  const [projectsCache, setProjectsCache] = useState({});
  const [onboardingCache, setOnboardingCache] = useState({});
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Synthesis controls (Left container)
  const sprintWindow = useMemo(() => getDefaultSprintWindow(), []);
  const [projectScope, setProjectScope] = useState('overall');
  const [dateRangePreset, setDateRangePreset] = useState('disable');
  const [dateFrom, setDateFrom] = useState(sprintWindow.start);
  const [dateTo, setDateTo] = useState(sprintWindow.end);
  const [logFilter, setLogFilter] = useState('both'); // 'active_only' | 'blockers_only' | 'both'
  const [includeObservations, setIncludeObservations] = useState(true);

  // On-demand AI analysis state (Right container — NEVER triggers on mount/switch)
  const [analytics, setAnalytics] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [activitySearchKeyword, setActivitySearchKeyword] = useState('');
  const [selectedLogForDetail, setSelectedLogForDetail] = useState(null);

  // 1. Load PM's Workforce Directory contributors once (pure SQLite, zero AI calls)
  useEffect(() => {
    let cancelled = false;
    async function loadDirectory() {
      setDirectoryLoading(true);
      try {
        const res = await api.employees.getAll();
        if (cancelled) return;
        const emps = res.employees || [];
        setEmployees(emps);

        if (emps.length === 0) {
          setSelectedId(null);
          return;
        }

        const hasMatch = normalizedPropId !== null && emps.some(e => e.id === normalizedPropId);
        if (hasMatch) {
          setSelectedId(normalizedPropId);
        } else {
          const fallbackId = emps[0].id;
          setSelectedId(fallbackId);
          onSelectEmployee?.(fallbackId);
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load employee directory:', err);
        setError(err.message || 'Failed to load workforce directory');
      } finally {
        if (!cancelled) setDirectoryLoading(false);
      }
    }
    loadDirectory();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync external employeeId prop if updated externally (still no AI auto-call)
  useEffect(() => {
    if (employees.length === 0) return;
    if (normalizedPropId !== null && employees.some(e => e.id === normalizedPropId) && normalizedPropId !== selectedId) {
      setSelectedId(normalizedPropId);
      setAnalytics(null);
      setProjectScope('overall');
      setError(null);
    }
  }, [normalizedPropId, employees]);

  // 2. Fetch and cache assigned projects for selected contributor (pure SQLite, zero AI calls)
  useEffect(() => {
    if (!selectedId) return;
    if (projectsCache[selectedId]) return;

    let cancelled = false;
    async function loadContributorProjects() {
      setLoadingProjects(true);
      try {
        const res = await api.employees.getProjects(selectedId);
        if (cancelled) return;
        setProjectsCache(prev => ({
          ...prev,
          [selectedId]: res?.projects || []
        }));
        if (res?.onboarding_date) {
          setOnboardingCache(prev => ({
            ...prev,
            [selectedId]: res.onboarding_date
          }));
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load contributor projects:', err);
          setProjectsCache(prev => ({ ...prev, [selectedId]: [] }));
        }
      } finally {
        if (!cancelled) setLoadingProjects(false);
      }
    }
    loadContributorProjects();
    return () => {
      cancelled = true;
    };
  }, [selectedId, projectsCache]);

  const handleSelectContributor = (empId) => {
    if (empId === selectedId) return;
    setSelectedId(empId);
    onSelectEmployee?.(empId);
    setProjectScope('overall');
    setAnalytics(null);
    setError(null);
    setActivitySearchKeyword('');
  };

  const handleDatePresetChange = (preset) => {
    setDateRangePreset(preset);
    const now = new Date();
    const todayStr = formatDateISO(now);
    const yesterdayStr = formatDateISO(new Date(now.getTime() - 86400000));
    const sevenDaysAgoStr = formatDateISO(new Date(now.getTime() - 7 * 86400000));

    if (preset === 'today') {
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (preset === 'yesterday') {
      setDateFrom(yesterdayStr);
      setDateTo(yesterdayStr);
    } else if (preset === 'this_week') {
      setDateFrom(sevenDaysAgoStr);
      setDateTo(todayStr);
    } else if (preset === 'full_sprint') {
      setDateFrom(sprintWindow.start);
      setDateTo(sprintWindow.end);
    }
  };

  // 3. Explicit on-click AI summary generation
  const handleGenerateAISummary = async () => {
    if (!selectedId) return;
    setGenerating(true);
    setError(null);
    try {
      const payload = {
        project_id: projectScope,
        disable_timeframe: dateRangePreset === 'disable',
        date_from: dateRangePreset === 'disable' ? null : dateFrom,
        date_to: dateRangePreset === 'disable' ? null : dateTo,
        log_filter: logFilter,
        include_observations: includeObservations
      };
      const data = await api.employees.generateAnalytics(selectedId, payload);
      setAnalytics(data);
    } catch (err) {
      console.error('Failed to generate Employee 360 AI summary:', err);
      setError(err.message || 'Unable to generate 360° AI analysis.');
    } finally {
      setGenerating(false);
    }
  };

  // Filtered contributors for the left search & cache box
  const filteredContributors = useMemo(() => {
    const q = contributorSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(e =>
      (e.full_name || '').toLowerCase().includes(q) ||
      (e.role_title || '').toLowerCase().includes(q) ||
      (e.email || '').toLowerCase().includes(q)
    );
  }, [employees, contributorSearch]);

  const selectedEmployee = useMemo(
    () => employees.find(e => e.id === selectedId) || null,
    [employees, selectedId]
  );
  const contributorProjects = selectedId ? (projectsCache[selectedId] || []) : [];
  const selectedOnboardingDate = (selectedId && onboardingCache[selectedId]) ||
    (selectedEmployee?.created_at ? String(selectedEmployee.created_at).slice(0, 10) : null);
  const todayISO = formatDateISO(new Date());

  const emp = analytics?.employee;
  const mod1 = analytics?.module1_allocation;
  const mod2 = analytics?.module2_history;
  const mod3 = analytics?.module3_inactivity;
  const mod4 = analytics?.module4_ai_profile;
  const applied = analytics?.filters_applied;

  const showBlockersSection = applied
    ? applied.log_filter !== 'active_only'
    : logFilter !== 'active_only';
  const showObservationsSection = applied
    ? applied.include_observations !== false
    : includeObservations;

  const allLogs = mod2?.logs || [];
  const filteredLogs = allLogs.filter(l => {
    if (!activitySearchKeyword.trim()) return true;
    const term = activitySearchKeyword.toLowerCase();
    const text = (l.work_text || l.no_work_reason || '').toLowerCase();
    const task = (l.task_title || '').toLowerCase();
    const project = (l.project_title || '').toLowerCase();
    return text.includes(term) || task.includes(term) || project.includes(term);
  });

  const renderCheckboxRow = ({ checked, onClick, label, accent = 'amber' }) => {
    const activeBoxCls = accent === 'rose'
      ? 'bg-rose-500 border-rose-500 text-white'
      : accent === 'emerald'
      ? 'bg-emerald-500 border-emerald-500 text-slate-950'
      : 'bg-[var(--acube-gold)] border-[var(--acube-gold)] text-slate-950';

    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={onClick}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left border transition-all cursor-pointer ${
          checked
            ? 'bg-amber-500/10 dark:bg-[#eeb20d]/15 border-amber-500/45 text-slate-900 dark:text-[#f8d068] font-semibold shadow-2xs'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
        }`}
      >
        <span
          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
            checked
              ? activeBoxCls
              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
          }`}
        >
          {checked && <Check className="w-3 h-3 stroke-[3]" />}
        </span>
        <span className="flex-1 leading-snug">{label}</span>
      </button>
    );
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* ── Retained Top Action Header (Dropdown & 1-Click Dossier removed as requested) ── */}
      <div
        className="jira-card p-5 flex flex-wrap items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#2a2824] text-slate-500 dark:text-[#8e8b85] hover:text-[var(--acube-gold)] transition-colors mr-1 cursor-pointer"
              title="Back to Workforce Directory"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="p-2.5 rounded-lg bg-[var(--acube-gold)]/10 text-[var(--acube-gold)]">
            <User className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
              360° Employee Analysis Portal
            </h2>
          </div>
        </div>
      </div>

      {/* ── Split Screen Layout: Left Configuration & Cache | Right On-Demand AI Container ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ── LEFT CONTAINER: Search & Cache, Dynamic Project Dropdown, Timeframe, Checkboxes & Generate ── */}
        <div className="lg:col-span-4 xl:col-span-4 space-y-4">
          <div
            className="p-5 space-y-5 shadow-sm rounded-2xl"
            style={{
              background: 'var(--color-surface-solid)',
              border: '1px solid var(--color-border)'
            }}
          >
            {/* Panel Header */}
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-[#f8d068]">
                <Filter className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Analysis Configuration
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Configure contributor scope &amp; generate AI insights on demand
                </p>
              </div>
            </div>

            {/* 1. Search Bar & Cached Contributors List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-amber-500" />
                  <span>Select Contributor</span>
                </label>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {filteredContributors.length} / {employees.length}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={contributorSearch}
                  onChange={(e) => setContributorSearch(e.target.value)}
                  placeholder="Search contributor by name or role..."
                  className="jira-input !pl-9 !pr-8 text-xs w-full"
                />
                {contributorSearch && (
                  <button
                    type="button"
                    onClick={() => setContributorSearch('')}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Cached Contributor List */}
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-2">
                {directoryLoading ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                    <span>Loading contributors...</span>
                  </div>
                ) : filteredContributors.length === 0 ? (
                  <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    {employees.length === 0 ? 'No contributors in your workforce directory.' : `No contributors match "${contributorSearch}".`}
                  </div>
                ) : (
                  filteredContributors.map(c => {
                    const isSelected = c.id === selectedId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectContributor(c.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/10 dark:bg-[#eeb20d]/15 border-amber-500/50 shadow-xs'
                            : 'border-transparent hover:bg-white dark:hover:bg-slate-900/70'
                        }`}
                      >
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 overflow-hidden border ${
                            isSelected
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
                          }`}
                        >
                          {c.avatar_url ? (
                            <img src={c.avatar_url} alt={c.full_name} className="w-full h-full object-cover" />
                          ) : (
                            (c.full_name || 'U').charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-bold truncate ${isSelected ? 'text-amber-700 dark:text-[#f8d068]' : 'text-slate-800 dark:text-slate-200'}`}>
                            {c.full_name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {c.role_title || 'Contributor'}
                          </div>
                        </div>
                        {isSelected && (
                          <span className="w-2 h-2 rounded-full bg-[var(--acube-gold)] shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 2. Dynamic Project Scope Dropdown (Updates per selected contributor + fixed Overall Performance) */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <FolderGit2 className="w-3.5 h-3.5 text-amber-500" />
                  <span>Project Scope</span>
                </label>
                {loadingProjects ? (
                  <span className="text-[10px] text-amber-500 font-medium flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Syncing...
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {contributorProjects.length} project(s)
                  </span>
                )}
              </div>
              <select
                value={projectScope}
                disabled={!selectedId || loadingProjects}
                onChange={(e) => setProjectScope(e.target.value)}
                className="jira-select w-full"
              >
                <option value="overall">Overall Performance</option>
                {contributorProjects.map(p => (
                  <option key={p.id} value={String(p.id)}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Timeframe Window Section (with Disable Timeframe from Onboarding Date) */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-amber-500" />
                  <span>Timeframe Window</span>
                </label>
                <span className="text-[10px] font-mono text-amber-600 dark:text-[#f8d068] font-bold truncate">
                  {dateRangePreset === 'disable'
                    ? `${selectedOnboardingDate || 'Onboarding'} → ${todayISO}`
                    : `${dateFrom} → ${dateTo}`}
                </span>
              </div>

              <select
                value={dateRangePreset}
                onChange={(e) => handleDatePresetChange(e.target.value)}
                className="jira-select w-full"
              >
                <option value="disable">Disable Timeframe (Since Onboarding Date)</option>
                <option value="full_sprint">Active Sprint ({sprintWindow.label})</option>
                <option value="this_week">Last 7 Days</option>
                <option value="today">Today Only</option>
                <option value="yesterday">Yesterday</option>
                <option value="custom">Custom Date Range</option>
              </select>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-[10px] block text-slate-500 dark:text-slate-400 font-medium mb-1">From:</span>
                  <input
                    type="date"
                    disabled={dateRangePreset === 'disable'}
                    value={dateRangePreset === 'disable' ? (selectedOnboardingDate || '') : dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setDateRangePreset('custom');
                    }}
                    className={`w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500 ${
                      dateRangePreset === 'disable' ? 'opacity-50 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
                <div>
                  <span className="text-[10px] block text-slate-500 dark:text-slate-400 font-medium mb-1">To:</span>
                  <input
                    type="date"
                    disabled={dateRangePreset === 'disable'}
                    value={dateRangePreset === 'disable' ? todayISO : dateTo}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setDateRangePreset('custom');
                    }}
                    className={`w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500 ${
                      dateRangePreset === 'disable' ? 'opacity-50 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
              </div>
            </div>

            {/* 4. Checkbox Filter Subsections */}
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              {/* Subsection I: Logs */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mb-1.5">
                  <CheckSquare className="w-3.5 h-3.5 text-amber-500" />
                  <span>Logs</span>
                </label>
                {renderCheckboxRow({
                  checked: logFilter === 'active_only',
                  onClick: () => setLogFilter('active_only'),
                  label: 'Active Logs only',
                  accent: 'emerald'
                })}
                {renderCheckboxRow({
                  checked: logFilter === 'blockers_only',
                  onClick: () => setLogFilter('blockers_only'),
                  label: 'Blockers only',
                  accent: 'rose'
                })}
                {renderCheckboxRow({
                  checked: logFilter === 'both',
                  onClick: () => setLogFilter('both'),
                  label: 'Both (Active + Blockers)',
                  accent: 'amber'
                })}
              </div>

              {/* Subsection II: PM Key Observations & Action Plan */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mb-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>PM Key Observations &amp; Action Plan</span>
                </label>
                {renderCheckboxRow({
                  checked: includeObservations === true,
                  onClick: () => setIncludeObservations(true),
                  label: 'Include PM Key Observations & Action Plan',
                  accent: 'amber'
                })}
                {renderCheckboxRow({
                  checked: includeObservations === false,
                  onClick: () => setIncludeObservations(false),
                  label: 'Do not include PM Key Observations & Action Plan',
                  accent: 'amber'
                })}
              </div>
            </div>

            {/* 5. Generate AI Summary Button (Strictly triggers AI on explicit click) */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleGenerateAISummary}
                disabled={!selectedId || generating}
                className="btn-ai-glow w-full py-3 px-4 rounded-xl flex items-center justify-center gap-2 font-bold text-sm shadow-md transition-all disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
                <span>{generating ? 'Synthesizing with AI...' : 'Generate AI Summary'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* ── RIGHT CONTAINER: Empty State / Loading / Generated 360° AI Summary ── */}
        <div className="lg:col-span-8 xl:col-span-8 min-w-0">
          {generating ? (
            <div
              className="p-12 text-center flex flex-col items-center justify-center min-h-[520px] space-y-4 animate-fade-up shadow-sm rounded-2xl"
              style={{
                background: 'var(--color-surface-solid)',
                border: '1px solid var(--color-border)'
              }}
            >
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-500 mb-1">
                <Sparkles className="w-7 h-7 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  AI Synthesis In Progress
                </h3>
                <p className="text-xs max-w-md text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Analyzing {selectedEmployee?.full_name || 'contributor'} telemetry, sprint deliverables, and daily logs across your selected scope via Gemini AI...
                </p>
              </div>
            </div>
          ) : error ? (
            <div
              className="py-20 px-6 text-center jira-card space-y-3 rounded-2xl"
              style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
            >
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="text-base font-bold" style={{ color: 'var(--color-text-1)' }}>
                Unable to Generate 360° Analysis
              </p>
              <p className="text-xs text-slate-500 dark:text-gray-400 max-w-md mx-auto">{error}</p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleGenerateAISummary}
                  disabled={!selectedId}
                  className="btn-primary cursor-pointer"
                >
                  <span>Retry Analysis</span>
                </button>
              </div>
            </div>
          ) : !analytics || !emp ? (
            <div
              className="p-12 text-center flex flex-col items-center justify-center min-h-[520px] space-y-3 rounded-2xl"
              style={{
                background: 'var(--color-surface-solid)',
                border: '1px dashed var(--color-border)'
              }}
            >
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 dark:bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-[#f8d068] mb-1">
                <FileText className="w-7 h-7 stroke-[1.5]" />
              </div>
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                No summary generated till now
              </h3>
              <p className="text-xs max-w-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Select a contributor, project scope, timeframe, and filter options on the left, then click{' '}
                <strong className="text-amber-600 dark:text-[#eeb20d]">Generate AI Summary</strong> to synthesize insights.
              </p>
            </div>
          ) : (
            <div className="space-y-6 animate-fade-up">
              {/* ── MODULE 1: Executive Contributor Snapshot & Scope Summary ── */}
              <div
                className="jira-card p-6 border-l-4 border-l-[var(--acube-gold)]"
                style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[var(--acube-gold)]">
                    Module 1: Contributor Snapshot &amp; Workload Allocation
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                      Scope: {applied?.scope_label || 'Overall Performance'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                      {applied?.timeframe_label || 'All Time'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border-2 border-[var(--acube-gold)] flex items-center justify-center font-bold text-lg shrink-0 overflow-hidden shadow-md">
                      {emp.avatar_url ? (
                        <img src={emp.avatar_url} alt={emp.full_name} className="w-full h-full object-cover" />
                      ) : (
                        emp.full_name ? emp.full_name.charAt(0).toUpperCase() : 'U'
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-xl font-black" style={{ color: 'var(--color-text-1)' }}>{emp.full_name}</h2>
                        <span className="lozenge font-bold text-slate-950 dark:text-slate-900" style={{ background: 'var(--acube-gold)' }}>{emp.role_title}</span>
                        {emp.employment_type && (
                          <span className={`lozenge font-semibold text-xs ${
                            emp.employment_type.toLowerCase().includes('intern')
                              ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                              : 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                          }`}>
                            {emp.employment_type}
                          </span>
                        )}
                        <span className={`lozenge font-mono uppercase ${
                          String(emp.status || 'active').toLowerCase() === 'inactive'
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700'
                            : 'lozenge-success'
                        }`}>
                          {emp.status || 'Active'}
                        </span>
                      </div>
                      <p className="text-xs font-mono mt-1 text-slate-500 dark:text-slate-400">{emp.email}</p>
                      <p className="text-[11px] text-slate-600 dark:text-gray-400 mt-0.5">
                        Allocated to <b className="text-[var(--acube-gold)] font-bold">{mod1?.projects?.length || 0} Project(s)</b> •{' '}
                        <b className="text-blue-600 dark:text-blue-400 font-bold">{mod1?.tasks?.length || 0} Task Deliverable(s)</b>
                      </p>
                    </div>
                  </div>

                  {/* Module 1 Metrics Strip */}
                  <div className="flex flex-wrap gap-3">
                    {(() => {
                      const hasLogs = (mod2?.total_logs_submitted ?? 0) > 0 && mod2?.consistency_score !== null && mod2?.consistency_score !== undefined;
                      const scoreVal = mod2?.consistency_score;
                      const scoreTextCls = !hasLogs
                        ? 'text-slate-500 dark:text-slate-400'
                        : scoreVal >= 75
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : scoreVal >= 50
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400';
                      return (
                        <div className="stat-card" style={{ background: 'var(--table-th-bg)', minWidth: '110px' }}>
                          <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider">Consistency</div>
                          <div className={`text-2xl font-black mt-0.5 ${scoreTextCls}`}>
                            {hasLogs ? `${scoreVal}%` : '—'}
                          </div>
                          <div className={`text-[10px] font-semibold mt-0.5 ${scoreTextCls}`}>
                            {hasLogs ? 'Log Health' : 'No Logs Yet'}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="stat-card" style={{ background: 'var(--table-th-bg)', minWidth: '100px' }}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider">Done Logs</div>
                      <div className="text-2xl font-black mt-0.5 text-blue-600 dark:text-blue-400">
                        {mod2?.green_logs_count || 0}
                      </div>
                      <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-500 mt-0.5">Submissions</div>
                    </div>

                    <div className="stat-card" style={{ background: 'var(--table-th-bg)', minWidth: '100px' }}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider">Blockers</div>
                      <div className="text-2xl font-black mt-0.5 text-rose-600 dark:text-rose-500">
                        {mod2?.blocker_logs_count || 0}
                      </div>
                      <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-500 mt-0.5">Reported Days</div>
                    </div>

                    <div className="stat-card" style={{ background: 'var(--table-th-bg)', minWidth: '100px' }}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider">Active Tasks</div>
                      <div className="text-2xl font-black mt-0.5" style={{ color: 'var(--color-text-1)' }}>
                        {mod1?.active_task_count || 0}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 dark:text-gray-400 mt-0.5">In Progress</div>
                    </div>
                  </div>
                </div>

                {/* Assigned Projects & Task Deliverables Breakdown */}
                <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <FolderGit2 className="w-3.5 h-3.5 text-[var(--acube-gold)]" />
                      <span>Assigned Projects ({mod1?.projects?.length || 0})</span>
                    </div>
                    {(!mod1?.projects || mod1.projects.length === 0) ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">No projects assigned in this scope.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {mod1.projects.map(proj => (
                          <span
                            key={proj.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/70"
                            style={{ color: 'var(--color-text-1)' }}
                          >
                            <span className="truncate max-w-[180px]" title={proj.title}>{proj.title}</span>
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {proj.status || 'active'}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-blue-500" />
                      <span>Assigned Task Deliverables ({mod1?.tasks?.length || 0})</span>
                    </div>
                    {(!mod1?.tasks || mod1.tasks.length === 0) ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">No task deliverables assigned in this scope.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
                        {mod1.tasks.map(task => (
                          <div
                            key={task.id}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-semibold truncate block" style={{ color: 'var(--color-text-1)' }} title={task.title}>
                                {task.title}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate block">
                                {task.project_title} • {task.green_days || 0} Done / {task.blocker_days || 0} Blocker logs
                              </span>
                            </div>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                              {task.status || 'To Do'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Workload Capacity Bar */}
                {(() => {
                  const workloadPct = mod1?.workload_capacity_pct ?? 0;
                  return (
                    <div className="mt-5 pt-4 border-t border-slate-200 dark:border-gray-700/80 flex items-center justify-between flex-wrap gap-4 bg-slate-50 dark:bg-[#0d0c0a] -mx-6 -mb-6 p-4 rounded-b-xl">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="p-1.5 rounded-lg bg-[var(--acube-gold)]/20 text-[var(--acube-gold)]">
                          <Target className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-bold text-slate-700 dark:text-[#c5c4c1] uppercase tracking-wide">Workload Capacity:</span>
                        <span className={`text-xs font-bold px-3 py-1 rounded-full border shadow-sm ${
                          (mod1?.active_task_count || 0) >= 4
                            ? 'text-red-700 dark:text-red-300 bg-red-100 dark:bg-red-900/30 border-red-300 dark:border-red-800'
                            : (mod1?.active_task_count || 0) >= 2
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/30 border-emerald-300 dark:border-emerald-800'
                            : (mod1?.active_task_count || 0) === 1
                            ? 'text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/30 border-blue-300 dark:border-blue-800'
                            : 'text-slate-700 dark:text-gray-300 bg-slate-200 dark:bg-gray-800 border-slate-300 dark:border-gray-700'
                        }`}>
                          {mod1?.workload_status || 'Unassigned / Available (0 active tasks)'}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-xs font-black text-slate-900 dark:text-[#f0ede8]">
                            {workloadPct}%
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-gray-400 ml-1 font-medium">
                            ({mod1?.active_task_count || 0} active / {mod1?.tasks?.length || 0} total)
                          </span>
                        </div>
                        <div className="w-36 sm:w-48 bg-slate-200 dark:bg-gray-800 rounded-full h-3 overflow-hidden border border-slate-300 dark:border-gray-700/80 p-0.5 shadow-inner">
                          <div
                            className={`h-full rounded-full transition-all duration-500 font-bold ${
                              (mod1?.active_task_count || 0) >= 4
                                ? 'bg-gradient-to-r from-orange-500 to-red-600'
                                : (mod1?.active_task_count || 0) >= 2
                                ? 'bg-gradient-to-r from-teal-500 to-emerald-600'
                                : (mod1?.active_task_count || 0) === 1
                                ? 'bg-gradient-to-r from-cyan-500 to-blue-600'
                                : 'bg-slate-400 dark:bg-gray-500'
                            }`}
                            style={{ width: `${workloadPct > 0 ? Math.min(100, Math.max(8, workloadPct)) : 0}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* ── AI Diagnostic Summary Card (Module 4) ── */}
              <div
                className="jira-card p-6 flex flex-col justify-between"
                style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-indigo-500 dark:text-indigo-400" />
                      <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                        PM Performance &amp; AI Diagnostic Profile
                      </h3>
                      {mod4?.ai_powered && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                          Gemini AI
                        </span>
                      )}
                    </div>
                    <span className={`lozenge font-bold ${
                      (mod4?.productivity_score || '').includes('Exceptional')
                        ? 'lozenge-success'
                        : (mod4?.productivity_score || '').includes('Strong')
                        ? 'lozenge-blue'
                        : (mod4?.productivity_score || '').includes('Moderate')
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                        : (mod4?.productivity_score || '').includes('No Logs')
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                        : 'lozenge-danger'
                    }`}>
                      {mod4?.productivity_score || 'Strong (A)'}
                    </span>
                  </div>

                  {/* Executive PM Performance Summary */}
                  {mod4?.executive_assessment && (
                    <div className="p-4 rounded-xl bg-blue-50/90 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-900/50 text-xs leading-relaxed space-y-1.5">
                      <div className="font-bold text-[11px] uppercase tracking-wider text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>Executive PM Performance Summary</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-[#c5c4c1] leading-relaxed font-sans font-medium">
                        {mod4.executive_assessment}
                      </p>
                    </div>
                  )}

                  {/* Core Strengths Badges */}
                  <div>
                    <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                      Validated Core Competencies
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(mod4?.core_strengths || []).map((strength, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shadow-sm"
                        >
                          <Zap className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          {strength}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Conditional Subsection II: PM Key Observations & Action Plan */}
                  {showObservationsSection && (
                    <div className="space-y-2">
                      <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 uppercase tracking-wider">
                        PM Key Observations &amp; Action Plan
                      </div>
                      {(mod4?.summary_bullet_points || []).map((point, i) => {
                        const parts = point.split(':');
                        const title = parts.length > 1 ? parts[0] : null;
                        const desc = parts.length > 1 ? parts.slice(1).join(':') : point;
                        return (
                          <div
                            key={i}
                            className="p-3 rounded-lg border text-xs leading-relaxed transition-colors border-slate-200 dark:border-white/10"
                            style={{ background: 'var(--table-th-bg)' }}
                          >
                            {title ? (
                              <>
                                <span className="font-bold text-slate-900 dark:text-[#f0ede8] block mb-0.5">{title}</span>
                                <span className="text-slate-700 dark:text-[#c5c4c1] font-medium">{desc}</span>
                              </>
                            ) : (
                              <span className="text-slate-700 dark:text-[#c5c4c1] font-medium">{desc}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {(mod4?.key_milestone_delivery || (showObservationsSection && mod4?.pm_recommendations)) && (
                  <div className="mt-4 pt-3 border-t border-slate-200 dark:border-gray-800 space-y-1.5 text-[11px]">
                    {mod4?.key_milestone_delivery && (
                      <div className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-500 flex-shrink-0" />
                        <span><b>Primary Milestone:</b> {mod4.key_milestone_delivery}</span>
                      </div>
                    )}
                    {showObservationsSection && mod4?.pm_recommendations && (
                      <div className="text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                        <span><b>PM Recommendation:</b> {mod4.pm_recommendations}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ── Impediment & Blocker Summary (Shown whenever Blockers Only or Both is chosen) ── */}
              {showBlockersSection && (
                <div
                  className="jira-card p-6 flex flex-col justify-between"
                  style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
                >
                  <div>
                    <div className="flex items-center gap-2 mb-4">
                      <AlertTriangle className="w-5 h-5 text-rose-500" />
                      <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                        Impediment &amp; Inactivity Analysis
                      </h3>
                    </div>

                    {/* Blocker Category Chips (External Vendor, Internal Dept, Personal/Leave) */}
                    <div className="grid grid-cols-3 gap-2 mb-4">
                      <div className="p-2.5 rounded-lg bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-900/50 text-center">
                        <div className="text-[10px] font-bold text-orange-700 dark:text-orange-400 uppercase">External Vendor</div>
                        <div className="text-base font-black text-orange-800 dark:text-orange-300 mt-0.5">
                          {mod3?.breakdown?.external_count || 0}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-900/50 text-center">
                        <div className="text-[10px] font-bold text-rose-700 dark:text-rose-400 uppercase">Internal Dept</div>
                        <div className="text-base font-black text-rose-800 dark:text-rose-300 mt-0.5">
                          {mod3?.breakdown?.internal_count || 0}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-900/50 text-center">
                        <div className="text-[10px] font-bold text-purple-700 dark:text-purple-400 uppercase">Personal/Leave</div>
                        <div className="text-base font-black text-purple-800 dark:text-purple-300 mt-0.5">
                          {mod3?.breakdown?.personal_count || 0}
                        </div>
                      </div>
                    </div>

                    {(!mod3?.blocker_logs || mod3.blocker_logs.length === 0) ? (
                      <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-900/50 text-xs font-semibold text-emerald-800 dark:text-emerald-400 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Clean Record — Zero recorded blockers or unexcused delays in this selection.</span>
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                        {mod3.blocker_logs.map((b, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/50 space-y-1 bg-rose-50/70 dark:bg-[rgba(255,0,0,0.05)]"
                          >
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <span className="font-bold text-rose-800 dark:text-rose-300">{b.task_title || 'Project Deliverable'}</span>
                              <span className="font-mono text-[10px] text-rose-700 dark:text-rose-400 font-semibold shrink-0">{b.log_date}</span>
                            </div>
                            <p className="text-xs text-rose-900 dark:text-rose-200 italic leading-snug">
                              "{b.no_work_reason}"
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {mod3?.recurring_impediment_note && (
                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-gray-800 text-[11px] text-slate-600 dark:text-gray-400 flex items-center gap-1.5">
                      <span className="font-bold text-slate-700 dark:text-gray-500">Diagnostic Note:</span>
                      <span>{mod3.recurring_impediment_note}</span>
                    </div>
                  )}
                </div>
              )}

              {/* ── Chronological Activity Stream (Filtered by Logs Checkbox, Project & Timeframe) ── */}
              <div
                className="jira-card p-6 space-y-4"
                style={{ background: 'var(--color-surface-solid)', border: '1px solid var(--color-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-gray-800">
                  <div>
                    <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                      Activity &amp; Ingestion History
                    </h3>
                    <p className="text-xs mt-0.5 text-slate-500 dark:text-slate-400">
                      Matching raw updates ({filteredLogs.length} entries)
                    </p>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={activitySearchKeyword}
                      onChange={(e) => setActivitySearchKeyword(e.target.value)}
                      placeholder="Filter activity logs..."
                      className="jira-input !pl-9 !pr-3 text-xs w-48 sm:w-56 bg-slate-50 dark:bg-[#0d0c0a] text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-800 focus:border-[var(--acube-gold)]"
                    />
                  </div>
                </div>

                {filteredLogs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-gray-400">
                    No daily logs recorded matching the selected filters.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredLogs.map(log => {
                      const isWorked = log.has_worked === 1;
                      return (
                        <div
                          key={log.id}
                          onClick={() => setSelectedLogForDetail({
                            employee: emp,
                            task: { title: log.task_title, start_date: log.start_date, end_date: log.end_date, project_title: log.project_title },
                            dayStatus: {
                              date: log.log_date,
                              status: isWorked ? 'logged' : 'no_work',
                              text: log.work_text,
                              reason: log.no_work_reason,
                              label: isWorked ? 'Logged Work' : 'Stalled'
                            }
                          })}
                          className={`p-4 rounded-lg border transition-all cursor-pointer hover:shadow-md hover:border-[var(--acube-gold)] ${
                            isWorked
                              ? 'bg-slate-50/70 dark:bg-white/[0.03] border-slate-200 dark:border-white/10'
                              : 'bg-rose-50/70 dark:bg-red-500/[0.05] border-rose-200 dark:border-red-500/30'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3 mb-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`lozenge ${isWorked ? 'lozenge-success' : 'lozenge-danger'}`}>
                                {isWorked ? 'Done' : 'Stalled'}
                              </span>
                              <span className="font-bold text-xs" style={{ color: 'var(--color-text-1)' }}>{log.task_title}</span>
                              {log.project_title && (
                                <span className="lozenge lozenge-default font-mono text-[10px]">{log.project_title}</span>
                              )}
                            </div>
                            <span className="font-mono text-xs text-slate-500 dark:text-gray-500 font-semibold">{log.log_date}</span>
                          </div>

                          <p className={`text-xs leading-relaxed ${isWorked ? 'text-slate-700 dark:text-slate-300' : 'text-rose-700 dark:text-rose-400 font-medium'}`}>
                            {isWorked ? log.work_text : `Stalled: "${log.no_work_reason}"`}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Detail Inspection Modal */}
      {selectedLogForDetail && (
        <LogDetailModal
          logData={selectedLogForDetail}
          onClose={() => setSelectedLogForDetail(null)}
        />
      )}
    </div>
  );
}

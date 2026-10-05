import React, { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Sparkles,
  Filter,
  CheckSquare,
  FolderGit2,
  Calendar,
  Layers,
  Copy,
  Check,
  Download,
  AlertCircle,
  TrendingUp,
  RefreshCw,
  Clock,
  ShieldAlert,
  ChevronRight,
  Users,
  Globe,
  FileText,
  PieChart,
  Target,
  Briefcase
} from 'lucide-react';

const PROJECT_PALETTE = [
  { gradient: 'from-blue-600 to-indigo-600', dot: '#2563eb' },
  { gradient: 'from-purple-600 to-fuchsia-600', dot: '#9333ea' },
  { gradient: 'from-amber-500 to-orange-500', dot: '#d97706' },
  { gradient: 'from-emerald-600 to-teal-600', dot: '#059669' },
  { gradient: 'from-rose-500 to-pink-600', dot: '#e11d48' },
  { gradient: 'from-cyan-600 to-sky-600', dot: '#0891b2' }
];

const getProjectPalette = (title = '', index = 0) => {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash << 5) - hash + title.charCodeAt(i);
    hash |= 0;
  }
  const chosenIndex = Math.abs(hash + index) % PROJECT_PALETTE.length;
  return PROJECT_PALETTE[chosenIndex];
};

const DIMENSIONS = [
  {
    id: 'multi_employee',
    name: 'Team Cohort Analysis',
    icon: Users,
  },
  {
    id: 'task_based',
    name: 'Task & Milestone Tracking',
    icon: CheckSquare,
  },
  {
    id: 'project_based',
    name: 'Project Health & Status',
    icon: FolderGit2,
  },
  {
    id: 'fleet_level',
    name: 'Fleet Level Macro Overview',
    icon: Globe,
  }
];

const formatDateISO = (d) => {
  if (!d) return '';
  const date = (d instanceof Date) ? d : new Date(d);
  if (isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getSprintDates = (workspaceId) => {
  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 86400000);
  let defaultRange = {
    start: formatDateISO(fourteenDaysAgo),
    end: formatDateISO(now),
    label: 'Current Sprint'
  };

  if (workspaceId) {
    try {
      const stored = localStorage.getItem(`pmpulse_sprintConfig_${workspaceId}`);
      if (stored) {
        const config = JSON.parse(stored);
        if (config.startDateISO && config.endDateISO) {
          return { start: config.startDateISO, end: config.endDateISO, label: `${config.start || config.startDateISO} — ${config.end || config.endDateISO}` };
        }
        if (config.start && config.end) {
          const parseSprintDate = (str) => {
            if (!str) return null;
            const direct = new Date(String(str).replace(/Sept/i, 'Sep'));
            if (!isNaN(direct.getTime())) return formatDateISO(direct);
            return null;
          };
          const s = parseSprintDate(config.start);
          const e = parseSprintDate(config.end);
          if (s && e) {
            return { start: s, end: e, label: `${config.start} — ${config.end}` };
          }
        }
      }
    } catch (e) {}
  }
  return defaultRange;
};

export default function AISummaryHub({ selectedWorkspace, activeDimension, onDimensionChange }) {
  const { user, allUsers } = useAuth();
  const [selectedDimension, setSelectedDimension] = useState(activeDimension || 'project_based');
  const [loading, setLoading] = useState(false);
  const [summaryData, setSummaryData] = useState(null);
  const [copied, setCopied] = useState(false);

  // Dynamic filter state
  const initialSprint = getSprintDates(selectedWorkspace?.id);
  const [dateRangePreset, setDateRangePreset] = useState('full_sprint');
  const [dateFrom, setDateFrom] = useState(initialSprint.start);
  const [dateTo, setDateTo] = useState(initialSprint.end);
  const [sprintLabel, setSprintLabel] = useState(initialSprint.label);
  const [statusFilter, setStatusFilter] = useState('all');

  // Multi-select entities
  const [projects, setProjects] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState([]);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);

  // Sync with selectedWorkspace changes
  useEffect(() => {
    if (selectedWorkspace?.id) {
      const sp = getSprintDates(selectedWorkspace.id);
      setSprintLabel(sp.label);
      if (dateRangePreset === 'full_sprint') {
        setDateFrom(sp.start);
        setDateTo(sp.end);
      }
      if (projects.length > 0) {
        const match = projects.find(p => p.id === selectedWorkspace.id || String(p.id) === String(selectedWorkspace.id));
        if (match) {
          setSelectedProjectIds([match.id]);
        }
      }
    }
  }, [selectedWorkspace?.id]);

  // Sync selectedDimension with activeDimension prop (if passed)
  useEffect(() => {
    if (activeDimension && activeDimension !== selectedDimension) {
      setSelectedDimension(activeDimension);
    }
  }, [activeDimension]);

  // Load projects and employees for filter dropdowns (Zero auto-generation)
  useEffect(() => {
    async function loadFilterCorpus() {
      try {
        const [projRes, empRes] = await Promise.all([
          api.projects.getAll(),
          api.employees.getAll()
        ]);
        const projectList = projRes.projects || [];
        const empList = empRes.employees || [];
        setProjects(projectList);
        setEmployees(empList);

        let initialProjIds = [];
        if (selectedWorkspace?.id) {
          const match = projectList.find(p => p.id === selectedWorkspace.id || String(p.id) === String(selectedWorkspace.id));
          if (match) {
            initialProjIds = [match.id];
          } else if (projectList.length > 0) {
            initialProjIds = [projectList[0].id];
          }
        } else if (projectList.length > 0) {
          initialProjIds = [projectList[0].id];
        }
        setSelectedProjectIds(initialProjIds);
      } catch (err) {
        console.error('Failed to load filter options:', err);
      }
    }
    loadFilterCorpus();
  }, []);

  const handleDatePresetChange = (preset) => {
    setDateRangePreset(preset);
    const now = new Date();
    const todayStr = formatDateISO(now);
    const yesterdayStr = formatDateISO(new Date(now.getTime() - 86400000));
    const sevenDaysAgoStr = formatDateISO(new Date(now.getTime() - 7 * 86400000));
    let newFrom = dateFrom;
    let newTo = dateTo;

    if (preset === 'today') {
      newFrom = todayStr;
      newTo = todayStr;
    } else if (preset === 'yesterday') {
      newFrom = yesterdayStr;
      newTo = yesterdayStr;
    } else if (preset === 'this_week') {
      newFrom = sevenDaysAgoStr;
      newTo = todayStr;
    } else if (preset === 'full_sprint') {
      const sp = getSprintDates(selectedWorkspace?.id);
      newFrom = sp.start;
      newTo = sp.end;
    } else if (preset === 'all_time') {
      newFrom = '2026-01-01';
      newTo = todayStr;
    }
    setDateFrom(newFrom);
    setDateTo(newTo);
  };

  const handleSelectDimension = (dimId) => {
    setSelectedDimension(dimId);
    onDimensionChange?.(dimId);

    if (dimId === 'fleet_level') {
      setSelectedProjectIds([]);
    } else if (selectedProjectIds.length === 0) {
      if (selectedWorkspace?.id) {
        const match = projects.find(p => p.id === selectedWorkspace.id || String(p.id) === String(selectedWorkspace.id));
        if (match) {
          setSelectedProjectIds([match.id]);
        } else if (projects.length > 0) {
          setSelectedProjectIds([projects[0].id]);
        }
      } else if (projects.length > 0) {
        setSelectedProjectIds([projects[0].id]);
      }
    }
  };

  const handleProjectScopeChange = (val) => {
    if (val === 'all') {
      setSelectedProjectIds([]);
      setSelectedDimension('fleet_level');
      onDimensionChange?.('fleet_level');
    } else {
      const newId = parseInt(val, 10);
      setSelectedProjectIds([newId]);
      if (selectedDimension === 'fleet_level') {
        setSelectedDimension('project_based');
        onDimensionChange?.('project_based');
      }
    }
  };

  const handleGenerateSummary = async (overrides = {}) => {
    setLoading(true);
    try {
      const activeDim = overrides.dimension !== undefined ? overrides.dimension : selectedDimension;
      const activeFrom = overrides.date_from !== undefined ? overrides.date_from : dateFrom;
      const activeTo = overrides.date_to !== undefined ? overrides.date_to : dateTo;
      const activeStatus = overrides.status_filter !== undefined ? overrides.status_filter : statusFilter;
      const activeProjIds = overrides.project_ids !== undefined ? overrides.project_ids : selectedProjectIds;
      const activeEmpIds = overrides.employee_ids !== undefined ? overrides.employee_ids : selectedEmployeeIds;

      const payload = {
        dimension: activeDim,
        date_from: activeFrom,
        date_to: activeTo,
        status_filter: activeStatus,
        project_ids: activeDim === 'fleet_level' ? [] : activeProjIds,
        employee_ids: activeEmpIds
      };

      const res = await api.ai.summarize(payload);
      setSummaryData(res);
    } catch (err) {
      alert(`AI Synthesis failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const copyExecutiveSummary = () => {
    if (!summaryData?.summary) return;
    const s = summaryData.summary;
    const textToCopy = `PULSEPM AI SYNTHESIS REPORT\nDimension: ${s.dimension}\nTitle: ${s.title}\nTimeframe: ${s.timeframe}\n\nEXECUTIVE SUMMARY:\n${s.executive_summary}\n\nKEY METRICS:\n${JSON.stringify(s.metrics, null, 2)}`;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const s = summaryData?.summary;
  const isFleetLevel = selectedDimension === 'fleet_level' ||
    s?.dimension?.toLowerCase().includes('fleet') ||
    s?.dimension?.toLowerCase().includes('overall');
  const showAccomplishments = statusFilter === 'all' || statusFilter === 'worked_only';
  const showBlockers = statusFilter === 'all' || statusFilter === 'blockers_only';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-fade-up">
      {/* ── LEFT BOX: Filter & Control Panel ── */}
      <div className="lg:col-span-4 xl:col-span-4 space-y-4">
        <div
          className="p-5 space-y-5 shadow-sm"
          style={{
            background: 'var(--color-surface-solid)',
            border: '1px solid var(--color-border)',
            borderRadius: '16px'
          }}
        >
          {/* Header */}
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-[#f8d068]">
              <Filter className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Filter Configuration
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Select scope and synthesis parameters
              </p>
            </div>
          </div>

          {/* 1. Synthesis Dimension Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Synthesis Dimension</span>
            </label>
            <div className="space-y-1.5">
              {DIMENSIONS.map(dim => {
                const Icon = dim.icon;
                const isSelected = selectedDimension === dim.id;
                return (
                  <button
                    key={dim.id}
                    type="button"
                    onClick={() => handleSelectDimension(dim.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-all text-left border ${
                      isSelected
                        ? 'bg-amber-500/10 dark:bg-[#eeb20d]/15 text-amber-900 dark:text-[#f8d068] border-amber-500/40 shadow-sm font-bold'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium'
                    }`}
                  >
                    <span className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{dim.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Timeframe Window */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-500" />
                <span>Timeframe Window</span>
              </label>
              <span className="text-[10px] font-mono text-amber-600 dark:text-[#f8d068] font-bold">{dateFrom} → {dateTo}</span>
            </div>
            <select
              value={dateRangePreset}
              onChange={(e) => handleDatePresetChange(e.target.value)}
              className="jira-select w-full"
            >
              <option value="full_sprint">Active Sprint ({sprintLabel})</option>
              <option value="this_week">Last 7 Days</option>
              <option value="today">Today Only</option>
              <option value="yesterday">Yesterday</option>
              <option value="all_time">All-Time (Full History)</option>
              <option value="custom">Custom Date Range</option>
            </select>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <span className="text-[10px] block text-slate-500 font-medium mb-1">From:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setDateRangePreset('custom');
                  }}
                  className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <span className="text-[10px] block text-slate-500 font-medium mb-1">To:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setDateRangePreset('custom');
                  }}
                  className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>

          {/* 3. Project Scope */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <FolderGit2 className="w-3.5 h-3.5 text-amber-500" />
              <span>Project Scope</span>
            </label>
            <select
              value={selectedProjectIds.length === 0 ? 'all' : (selectedProjectIds[0] || 'all')}
              onChange={(e) => handleProjectScopeChange(e.target.value)}
              className="jira-select w-full"
            >
              <option value="all">🌐 All Active Projects</option>
              {projects.map(p => {
                const isCurrentWs = selectedWorkspace && (p.id === selectedWorkspace.id || String(p.id) === String(selectedWorkspace.id));
                return (
                  <option key={p.id} value={p.id}>
                    📁 {p.title} {isCurrentWs ? ' ★ (Active Workspace)' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {/* 4. Log Status Filter */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5 text-amber-500" />
              <span>Log Status Filter</span>
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="jira-select w-full"
            >
              <option value="all">All Submissions (Logged + Blockers)</option>
              <option value="worked_only">Logged Work Only (Green)</option>
              <option value="blockers_only">Blockers Only (Red)</option>
            </select>
          </div>

          {/* 5. Trigger Action Button (Strictly runs only on click) */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleGenerateSummary()}
              disabled={loading}
              className="btn-ai-glow w-full py-3 px-4 rounded-xl flex items-center justify-center gap-2 font-bold text-sm shadow-md transition-all disabled:opacity-50"
            >
              <Sparkles className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Synthesizing with AI...' : 'Generate AI Summary'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── RIGHT BOX: Synthesis Interface ── */}
      <div className="lg:col-span-8 xl:col-span-8 min-w-0">
        {loading ? (
          <div
            className="p-12 text-center flex flex-col items-center justify-center min-h-[420px] space-y-4 animate-fade-up shadow-sm"
            style={{
              background: 'var(--color-surface-solid)',
              border: '1px solid var(--color-border)',
              borderRadius: '16px'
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
                Transforming daily contributor logs and blockers into an executive synthesis report across the selected dimension...
              </p>
            </div>
          </div>
        ) : !s ? (
          /* Default Empty State */
          <div
            className="p-12 text-center flex flex-col items-center justify-center min-h-[420px] space-y-3"
            style={{
              background: 'var(--color-surface-solid)',
              border: '1px dashed var(--color-border)',
              borderRadius: '16px'
            }}
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 dark:bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-[#f8d068] mb-1">
              <FileText className="w-7 h-7 stroke-[1.5]" />
            </div>
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
              No summary generated till now
            </h3>
            <p className="text-xs max-w-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Select your synthesis dimension and filter configuration on the left, then click <strong className="text-amber-600 dark:text-[#eeb20d]">Generate AI Summary</strong> to synthesize insights.
            </p>
          </div>
        ) : (
          /* Generated Report State */
          <div className="space-y-6 animate-fade-up">
            {/* Executive Header & Meta Strip */}
            <div
              className="p-6 border-l-4 border-l-amber-500 shadow-sm"
              style={{
                background: 'var(--color-surface-solid)',
                borderTop: '1px solid var(--color-border)',
                borderRight: '1px solid var(--color-border)',
                borderBottom: '1px solid var(--color-border)',
                borderRadius: '16px'
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="lozenge lozenge-blue">
                      {s.dimension?.toUpperCase()}
                    </span>
                    <span className="lozenge lozenge-default font-mono">
                      {s.timeframe}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold mt-1" style={{ color: 'var(--color-text-1)' }}>
                    {s.title}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={copyExecutiveSummary}
                    className="btn-secondary"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied!' : 'Copy Summary'}</span>
                  </button>
                </div>
              </div>

              {/* Synthesized Executive Summary Narrative */}
              <div className="mt-5">
                <h3 className="text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5 text-amber-600 dark:text-[#f8d068]">
                  <Sparkles className="w-4 h-4" />
                  <span>Executive Synthesis Narrative</span>
                </h3>
                <div
                  className="p-4 rounded-xl text-xs sm:text-sm leading-relaxed"
                  style={{ background: 'rgba(238,178,13,0.08)', border: '1px solid rgba(238,178,13,0.14)', color: 'var(--color-text-1)' }}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {s.executive_summary}
                  </p>
                </div>
              </div>

              {/* FLEET LEVEL MACRO VISUALS: Rendered strictly for Fleet-Level / All Active Projects */}
              {isFleetLevel && (s.fleet_employee_engagement?.length > 0 || s.fleet_project_progress?.length > 0) && (
                <div className="mt-6 pt-6 border-t border-slate-200/80 dark:border-slate-800 space-y-8">
                  {/* ───────────────────────────────────────────────────────────
                      VISUAL 1: Workforce Cross-Project Engagement & Allocation
                      (Horizontal 100% Stacked Distribution Bars + Focus Badges)
                  ─────────────────────────────────────────────────────────── */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                            <Users className="w-4 h-4" />
                          </div>
                          <h3 className="font-bold text-sm tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                            Workforce Cross-Project Engagement &amp; Allocation
                          </h3>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 ml-8">
                          Tracks in which project each contributor engages more &amp; verifies if effort is balanced across assignments or single-project focused.
                        </p>
                      </div>
                      <span className="lozenge lozenge-default text-[10px] font-mono">
                        {s.fleet_employee_engagement?.length || 0} Contributor(s) Analyzed
                      </span>
                    </div>

                    {/* AI Workforce Synthesis Callout */}
                    {s.fleet_ai_insights?.workforce_insight && (
                      <div
                        className="mb-4 p-3.5 rounded-xl flex items-start gap-2.5 text-xs leading-relaxed transition-all"
                        style={{
                          background: 'rgba(99, 102, 241, 0.07)',
                          border: '1px solid rgba(99, 102, 241, 0.2)',
                          color: 'var(--color-text-1)'
                        }}
                      >
                        <Sparkles className="w-4 h-4 text-indigo-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">
                            AI Workforce Allocation Synthesis:
                          </span>
                          <span className="text-slate-700 dark:text-slate-200">
                            {s.fleet_ai_insights.workforce_insight}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Employee Engagement Bars */}
                    <div className="space-y-4">
                      {s.fleet_employee_engagement?.map((emp, empIdx) => {
                        const initials = emp.employee_name
                          .split(' ')
                          .filter(Boolean)
                          .map(n => n[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase() || 'EM';

                        return (
                          <div
                            key={emp.user_id || empIdx}
                            className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800/80 transition-all shadow-sm"
                            style={{ background: 'var(--color-surface-elevated, var(--color-surface-solid))' }}
                          >
                            {/* Contributor Row Header */}
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
                              <div className="flex items-center gap-3 min-w-0">
                                {(() => {
                                  const matchingUser = allUsers?.find(u => (emp.user_id && u.id === emp.user_id) || (emp.employee_name && u.full_name?.toLowerCase() === emp.employee_name.toLowerCase()));
                                  const av = emp.avatar_url || (emp.user_id && user && emp.user_id === user.id ? user.avatar_url : null) || matchingUser?.avatar_url;
                                  return av ? (
                                    <img
                                      src={av}
                                      alt={emp.employee_name}
                                      className="w-8 h-8 rounded-full object-cover flex-shrink-0 shadow-sm border border-slate-300 dark:border-slate-700"
                                    />
                                  ) : (
                                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-500 to-indigo-600 text-white font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-sm">
                                      {initials}
                                    </div>
                                  );
                                })()}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-bold text-xs sm:text-sm truncate" style={{ color: 'var(--color-text-1)' }}>
                                      {emp.employee_name}
                                    </h4>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      • {emp.employee_role}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {emp.focus_label}
                                  </p>
                                </div>
                              </div>

                              {/* Focus Status & Allocation Badges */}
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                  {emp.allocated_projects_count} Project{emp.allocated_projects_count !== 1 ? 's' : ''} Assigned
                                </span>

                                {emp.focus_status === 'single_project' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                                    <span>🎯</span> Single-Project Focus
                                  </span>
                                )}
                                {emp.focus_status === 'balanced' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                                    <span>⚖️</span> Balanced Across Projects
                                  </span>
                                )}
                                {emp.focus_status === 'skewed' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/25">
                                    <span>⚡</span> Skewed Allocation
                                  </span>
                                )}
                                {emp.focus_status === 'idle' && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-500/10 text-slate-500 border border-slate-500/25">
                                    <span>💤</span> No Logs in Window
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Horizontal Multi-Segmented Stacked Allocation Bar */}
                            <div className="w-full">
                              <div className="h-6 w-full bg-slate-100 dark:bg-slate-800/80 rounded-lg overflow-hidden flex shadow-inner border border-slate-200/70 dark:border-slate-700/70">
                                {emp.total_logs > 0 && emp.active_projects_breakdown?.length > 0 ? (
                                  emp.active_projects_breakdown.map((p, pIdx) => {
                                    const palette = getProjectPalette(p.project_title, pIdx);
                                    return (
                                      <div
                                        key={p.project_id || pIdx}
                                        style={{ width: `${Math.max(p.percentage, 2)}%` }}
                                        title={`${p.project_title}: ${p.percentage}% (${p.count} update(s), ${p.green_count} green, ${p.blocker_count} blocker(s))`}
                                        className={`h-full bg-gradient-to-r ${palette.gradient} flex items-center justify-center text-white text-[10px] font-bold transition-all duration-300 relative group cursor-pointer`}
                                      >
                                        {p.percentage >= 15 && (
                                          <span className="px-1 truncate drop-shadow-sm">
                                            {p.project_title.slice(0, 18)}: {p.percentage}%
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400 dark:text-slate-500 italic">
                                    No daily logs recorded in this timeframe
                                  </div>
                                )}
                              </div>

                              {/* Allocated Projects Breakdown Pills */}
                              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                                {emp.allocated_projects?.map((projTitle, projIdx) => {
                                  const active = emp.active_projects_breakdown?.find(b => b.project_title === projTitle);
                                  const palette = getProjectPalette(projTitle, projIdx);

                                  if (active) {
                                    return (
                                      <div
                                        key={projIdx}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70"
                                      >
                                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: palette.dot }} />
                                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[200px]" title={projTitle}>
                                          {projTitle}
                                        </span>
                                        <span className="font-bold text-amber-600 dark:text-amber-400">
                                          {active.percentage}%
                                        </span>
                                        <span className="text-[10px] text-slate-400">
                                          ({active.count} log{active.count !== 1 ? 's' : ''}{active.blocker_count > 0 ? ` • ${active.blocker_count} blocker` : ''})
                                        </span>
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={projIdx}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-400 dark:text-slate-500 bg-slate-50/50 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-700/50"
                                      title="Contributor is allocated to this project but logged 0 daily updates in this date range"
                                    >
                                      <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 flex-shrink-0" />
                                      <span className="truncate max-w-[180px]">
                                        {projTitle}
                                      </span>
                                      <span className="font-bold text-slate-400">0%</span>
                                      <span className="text-[10px] italic">(Allocated • 0 logs)</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* ───────────────────────────────────────────────────────────
                      VISUAL 2: Fleet Project Progress & Completion Overview
                      (Circular SVG Radial Donut Gauges + Velocity Cards)
                  ─────────────────────────────────────────────────────────── */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            <TrendingUp className="w-4 h-4" />
                          </div>
                          <h3 className="font-bold text-sm tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                            Fleet Project Progress &amp; Completion Overview
                          </h3>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 ml-8">
                          Clear progress in % for each project under your management, identifying delivery velocity &amp; health.
                        </p>
                      </div>
                      <span className="lozenge lozenge-default text-[10px] font-mono">
                        {s.fleet_project_progress?.length || 0} Project(s) Managed
                      </span>
                    </div>

                    {/* AI Delivery Synthesis Callout */}
                    {s.fleet_ai_insights?.delivery_insight && (
                      <div
                        className="mb-4 p-3.5 rounded-xl flex items-start gap-2.5 text-xs leading-relaxed transition-all"
                        style={{
                          background: 'rgba(16, 185, 129, 0.07)',
                          border: '1px solid rgba(16, 185, 129, 0.2)',
                          color: 'var(--color-text-1)'
                        }}
                      >
                        <Sparkles className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 mr-1.5">
                            AI Project Delivery Synthesis:
                          </span>
                          <span className="text-slate-700 dark:text-slate-200">
                            {s.fleet_ai_insights.delivery_insight}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Project Progress Cards Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {s.fleet_project_progress?.map((proj, pIdx) => {
                        const pct = Math.min(Math.max(proj.progress_percentage || 0, 0), 100);
                        const radius = 18;
                        const circumference = 2 * Math.PI * radius; // ~113.1
                        const strokeOffset = circumference - (circumference * pct) / 100;

                        // Health badge color
                        const isHealthy = proj.health === 'Healthy';
                        const isAttention = proj.health === 'Attention Needed';

                        const meterColor = pct >= 70
                          ? '#10b981'
                          : pct >= 25
                          ? '#3b82f6'
                          : pct > 0
                          ? '#f59e0b'
                          : '#94a3b8';

                        return (
                          <div
                            key={proj.project_id || pIdx}
                            className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800/80 transition-all hover:border-amber-500/40 shadow-sm flex flex-col justify-between"
                            style={{ background: 'var(--color-surface-elevated, var(--color-surface-solid))' }}
                          >
                            {/* Card Header */}
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <FolderGit2 className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                                    <h4
                                      className="font-bold text-xs sm:text-sm truncate text-slate-900 dark:text-slate-100"
                                      title={proj.title}
                                    >
                                      {proj.title}
                                    </h4>
                                  </div>
                                  <div className="flex items-center gap-2 mt-1">
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {proj.category || 'General'}
                                    </span>
                                    <span className="text-[10px] text-slate-400">•</span>
                                    <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                      {proj.priority || 'Medium'}
                                    </span>
                                  </div>
                                </div>

                                {/* Health Status Pill */}
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    isHealthy
                                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                                      : isAttention
                                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
                                  }`}
                                >
                                  {isHealthy ? '● Healthy' : isAttention ? '▲ Attention' : '■ At Risk'}
                                </span>
                              </div>

                              {/* Circular Radial Donut Gauge & Metrics */}
                              <div className="my-3 flex items-center gap-4 p-3 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                                {/* SVG Radial Gauge */}
                                <div className="relative w-14 h-14 flex-shrink-0 flex items-center justify-center">
                                  <svg className="w-14 h-14 -rotate-90 transform" viewBox="0 0 44 44">
                                    <circle
                                      cx="22"
                                      cy="22"
                                      r={radius}
                                      stroke="currentColor"
                                      strokeWidth="4"
                                      fill="transparent"
                                      className="text-slate-200/80 dark:text-slate-700/60"
                                    />
                                    <circle
                                      cx="22"
                                      cy="22"
                                      r={radius}
                                      stroke={meterColor}
                                      strokeWidth="4"
                                      strokeDasharray={circumference}
                                      strokeDashoffset={strokeOffset}
                                      strokeLinecap="round"
                                      fill="transparent"
                                      className="transition-all duration-700 ease-out"
                                    />
                                  </svg>
                                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                                    <span className="text-xs font-black tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                                      {pct}%
                                    </span>
                                  </div>
                                </div>

                                {/* Deliverable Counters */}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-baseline justify-between gap-1">
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                      <strong className="text-sm font-extrabold text-amber-600 dark:text-amber-400">
                                        {proj.completed_tasks}
                                      </strong>{' '}
                                      / {proj.total_tasks} Tasks
                                    </span>
                                    <span className="text-[10px] text-slate-500">Shipped</span>
                                  </div>

                                  {/* Linear Progress Track */}
                                  <div className="h-1.5 w-full bg-slate-200/70 dark:bg-slate-700/60 rounded-full overflow-hidden mt-1.5">
                                    <div
                                      className="h-full rounded-full transition-all duration-500"
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor: meterColor
                                      }}
                                    />
                                  </div>

                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                                    {proj.active_tasks} In-Progress Deliverable{proj.active_tasks !== 1 ? 's' : ''}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Card Footer Meta */}
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="flex items-center gap-1">
                                <Users className="w-3 h-3 text-slate-400" />
                                {proj.active_contributors_count} Active Member{proj.active_contributors_count !== 1 ? 's' : ''}
                              </span>
                              <span className={proj.blocker_count > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-400'}>
                                {proj.blocker_count > 0 ? `⚠️ ${proj.blocker_count} Blocker(s)` : '✓ 0 Blockers'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Deep Insight Columns (Key Accomplishments & Blockers) */}
            {(showAccomplishments || showBlockers) && (
              <div className={`grid gap-6 ${statusFilter === 'all' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
                {/* Key Accomplishments */}
                {showAccomplishments && (
                  <div className="jira-card p-6" style={{ background: 'var(--color-surface-solid)' }}>
                    <div className="flex items-center gap-2 mb-4">
                      <TrendingUp className="w-4 h-4 text-emerald-600" />
                      <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                        Key Accomplishments &amp; Solved Work
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {(s.key_accomplishments || s.key_achievements || s.cross_functional_dependencies || s.solved_subtasks || s.milestone_review || s.macro_productivity_trends || [])?.map((acc, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-lg border border-emerald-500/30 dark:border-emerald-500/40 text-xs flex items-start gap-2.5 transition-colors"
                          style={{ background: 'var(--color-success-bg, rgba(56,221,159,0.12))' }}
                        >
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
                          <span
                            className="font-medium text-emerald-950 dark:text-emerald-100 leading-relaxed"
                            style={{ color: 'var(--color-success-text, #a7f3d0)' }}
                          >
                            {acc}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Critical Impediments & Action Items */}
                {showBlockers && (
                  <div className="jira-card p-6" style={{ background: 'var(--color-surface-solid)' }}>
                    <div className="flex items-center gap-2 mb-4">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                        Critical Impediments &amp; Action Items
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {(s.critical_impediments || s.logged_blockers || s.shared_impediments || s.unresolved_bugs_and_blockers || s.cumulative_blocker_analysis || (s.organizational_bottlenecks ? (Array.isArray(s.organizational_bottlenecks) ? s.organizational_bottlenecks : [s.organizational_bottlenecks]) : []))?.map((imp, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-lg border border-rose-500/30 dark:border-rose-500/40 text-xs flex items-start gap-2.5 transition-colors"
                          style={{ background: 'var(--color-danger-bg, rgba(255,107,107,0.12))' }}
                        >
                          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
                          <span
                            className="font-medium text-rose-950 dark:text-rose-100 leading-relaxed"
                            style={{ color: 'var(--color-danger-text, #fecdd3)' }}
                          >
                            {imp}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

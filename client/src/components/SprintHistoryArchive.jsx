import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  History,
  ArrowLeft,
  RefreshCw,
  CheckCircle2,
  RotateCcw,
  TrendingUp,
  Layers,
  Calendar,
  ChevronDown,
  ChevronUp,
  Loader2,
  BarChart3,
  Archive,
  User,
} from 'lucide-react';
import { api } from '../services/api';
import { computeSprintVelocitySummary } from '../utils/sprintMetrics';

const formatCompletedTimestamp = (isoStr) => {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export default function SprintHistoryArchive({
  selectedWorkspace,
  onBackToSprint,
  refreshTrigger = 0,
}) {
  const [archives, setArchives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedArchiveId, setExpandedArchiveId] = useState(null);
  const [snapshotFilter, setSnapshotFilter] = useState('all'); // 'all' | 'shipped' | 'rolled_over'

  const projectId = selectedWorkspace?.id;
  const projectTitle = selectedWorkspace?.title || selectedWorkspace?.name || 'Project Workspace';

  const fetchArchives = useCallback(async () => {
    if (!projectId) {
      setArchives([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError('');
      const res = await api.projects.getSprintArchives(projectId);
      setArchives(Array.isArray(res?.archives) ? res.archives : []);
    } catch (err) {
      console.error('Failed to load sprint archives:', err);
      setError(err?.message || 'Unable to load sprint history.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setExpandedArchiveId(null);
    setSnapshotFilter('all');
    fetchArchives();
  }, [fetchArchives, refreshTrigger]);

  const summary = useMemo(() => computeSprintVelocitySummary(archives), [archives]);

  const chronologicalArchives = useMemo(
    () => [...archives].sort((a, b) => Number(a.sprint_number || 0) - Number(b.sprint_number || 0)),
    [archives]
  );

  const maxTasksInChart = useMemo(() => {
    const maxVal = chronologicalArchives.reduce(
      (max, item) => Math.max(max, Number(item.planned_tasks || 0), Number(item.completed_tasks || 0)),
      0
    );
    return Math.max(1, maxVal);
  }, [chronologicalArchives]);

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
            <History className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Sprint History &amp; Velocity Archive
              </h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {projectTitle}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Immutable snapshot records captured automatically each time an active sprint is completed
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchArchives}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {onBackToSprint && (
            <button
              type="button"
              onClick={onBackToSprint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors shadow-xs cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Active Sprint</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Velocity KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed Sprints</span>
            <Archive className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900 dark:text-white">
            {summary.totalSprints}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Immutable sprint snapshots stored
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Velocity Rate</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
            {summary.avgCompletionPct.toFixed(1)}%
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Mean completion across archived sprints
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Tasks Shipped</span>
            <CheckCircle2 className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-indigo-600 dark:text-indigo-400">
            {summary.totalCompleted}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
              / {summary.totalPlanned} planned
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Delivered before sprint closure
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg Rollover / Sprint</span>
            <RotateCcw className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
            {summary.avgRollover.toFixed(1)}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {summary.totalRollover} total tasks rolled to Backlog
          </p>
        </div>
      </div>

      {/* Planned vs Completed Velocity Chart */}
      {chronologicalArchives.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Sprint Velocity Comparison (Planned vs. Completed Tasks)
              </h3>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-500/70 inline-block" />
                <span>Planned</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                <span>Completed (Shipped)</span>
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {chronologicalArchives.map((item) => {
              const plannedW = Math.round((Number(item.planned_tasks || 0) / maxTasksInChart) * 100);
              const completedW = Math.round((Number(item.completed_tasks || 0) / maxTasksInChart) * 100);
              return (
                <div key={item.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                  <div className="md:col-span-3 flex items-center justify-between md:justify-start gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {item.sprint_name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      ({item.start_date} — {item.end_date})
                    </span>
                  </div>
                  <div className="md:col-span-7 space-y-1">
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-sky-500/75 transition-all duration-300"
                        style={{ width: `${plannedW}%` }}
                      />
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${completedW}%` }}
                      />
                    </div>
                  </div>
                  <div className="md:col-span-2 text-right font-mono text-xs">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {item.completed_tasks}/{item.planned_tasks}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 ml-1.5">
                      ({Number(item.completion_pct || 0).toFixed(1)}%)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Immutable Sprint Archive Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Archived Sprint Ledger
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {archives.length} {archives.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {error ? (
          <div className="p-8 text-center text-sm text-rose-600 dark:text-rose-400">
            {error}
          </div>
        ) : loading ? (
          <div className="p-12 text-center text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-amber-500" />
            <span className="text-xs font-medium">Loading sprint history &amp; velocity archive...</span>
          </div>
        ) : archives.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <div className="w-11 h-11 rounded-full mx-auto bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
              <Archive className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No completed sprints archived yet
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Each time the Project Manager clicks <strong>Complete Active Sprint</strong> (or when an active sprint reaches its end date), an immutable Sprint 1, Sprint 2… snapshot with planned vs. completed tasks and rollover metrics is preserved here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-3">Sprint</th>
                  <th className="px-4 py-3">Sprint Window</th>
                  <th className="px-4 py-3">Planned</th>
                  <th className="px-4 py-3">Completed</th>
                  <th className="px-4 py-3 min-w-[160px]">Velocity %</th>
                  <th className="px-4 py-3">Rollover Count</th>
                  <th className="px-4 py-3">Completed On</th>
                  <th className="px-4 py-3 text-right">Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {archives.map((arch) => {
                  const isExpanded = expandedArchiveId === arch.id;
                  const pct = Number(arch.completion_pct || 0);
                  const snapshotTasks = Array.isArray(arch.tasksSnapshot) ? arch.tasksSnapshot : [];
                  const visibleSnapshotTasks = snapshotTasks.filter((t) =>
                    snapshotFilter === 'all' ? true : t.outcome === snapshotFilter
                  );

                  return (
                    <React.Fragment key={arch.id}>
                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {arch.sprint_name}
                          </div>
                          <span
                            className={`inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${
                              arch.completion_mode === 'auto_expired'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                            }`}
                          >
                            {arch.completion_mode === 'auto_expired' ? 'Auto-Expired' : 'Manual Close'}
                          </span>
                        </td>

                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                          <div className="flex items-center gap-1.5 font-medium">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{arch.start_date} — {arch.end_date}</span>
                          </div>
                          {arch.duration_days > 0 && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {arch.duration_days}d window
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {arch.planned_tasks}
                        </td>

                        <td className="px-4 py-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {arch.completed_tasks}
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700/70 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                pct >= 75
                                  ? 'bg-emerald-500'
                                  : pct >= 40
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          {arch.rollover_tasks > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              <RotateCcw className="w-3 h-3" />
                              <span>{arch.rollover_tasks}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                              0
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {formatCompletedTimestamp(arch.completed_at)}
                          </div>
                          {arch.completed_by_name && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                              <User className="w-3 h-3 shrink-0" />
                              <span>{arch.completed_by_name}</span>
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedArchiveId(isExpanded ? null : arch.id);
                              setSnapshotFilter('all');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide Tasks' : `Inspect (${snapshotTasks.length})`}</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={8} className="bg-slate-50/90 dark:bg-slate-950/50 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                Frozen Task Snapshot — {arch.sprint_name}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {[
                                  { id: 'all', label: `All (${snapshotTasks.length})` },
                                  { id: 'shipped', label: `Shipped (${arch.completed_tasks})` },
                                  { id: 'rolled_over', label: `Rolled Over (${arch.rollover_tasks})` },
                                ].map((f) => (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setSnapshotFilter(f.id)}
                                    className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      snapshotFilter === f.id
                                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {f.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {visibleSnapshotTasks.length === 0 ? (
                              <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                                No tasks match this snapshot filter.
                              </div>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                                <table className="w-full text-xs text-left">
                                  <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                                    <tr>
                                      <th className="px-3 py-2 font-semibold">Key</th>
                                      <th className="px-3 py-2 font-semibold">Task</th>
                                      <th className="px-3 py-2 font-semibold">Type</th>
                                      <th className="px-3 py-2 font-semibold">Assignee</th>
                                      <th className="px-3 py-2 font-semibold">Priority</th>
                                      <th className="px-3 py-2 font-semibold">Status at Close</th>
                                      <th className="px-3 py-2 font-semibold">Outcome</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                    {visibleSnapshotTasks.map((st, idx) => (
                                      <tr key={`${st.key}-${idx}`}>
                                        <td className="px-3 py-2 font-mono text-blue-600 dark:text-blue-400">{st.key}</td>
                                        <td className="px-3 py-2 text-slate-800 dark:text-slate-200 max-w-md truncate" title={st.title}>
                                          {st.title}
                                        </td>
                                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{st.type}</td>
                                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{st.assignee}</td>
                                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{st.priority}</td>
                                        <td className="px-3 py-2">
                                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                            {st.statusAtClose}
                                          </span>
                                        </td>
                                        <td className="px-3 py-2">
                                          {st.outcome === 'shipped' ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold">
                                              <CheckCircle2 className="w-3 h-3" />
                                              <span>Shipped</span>
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
                                              <RotateCcw className="w-3 h-3" />
                                              <span>Rolled Over</span>
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

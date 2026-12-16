import React from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  TrendingUp,
  FileCheck2,
  ShieldAlert,
  ArrowUpRight,
  Target,
  History,
} from 'lucide-react';
import { computeSprintMetrics, computePersonalSprintScorecard } from '../utils/sprintMetrics';

const HEALTH_BADGE_MAP = {
  completed: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  ahead: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  on_track: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  watch: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  behind: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
  overdue: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40',
  scheduled: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  empty: 'bg-slate-200/80 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600',
  unconfigured: 'bg-slate-200/80 dark:bg-slate-700/60 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-600',
};

export default function ActiveSprintBanner({
  sprintConfig,
  activeTasks = [],
  currentUser = null,
  projectLogs = [],
  logsLoading = false,
  onOpenDailyLogs,
  onOpenSprintHistory,
  onCompleteSprint,
  onConfigureSprint,
  canManageSprint = false,
}) {
  const metrics = computeSprintMetrics(sprintConfig, activeTasks);
  const scorecard = computePersonalSprintScorecard(sprintConfig, activeTasks, projectLogs, currentUser);
  const badgeCls = HEALTH_BADGE_MAP[metrics.healthStatus] || HEALTH_BADGE_MAP.unconfigured;

  const taskBarColor =
    metrics.healthStatus === 'overdue' || metrics.healthStatus === 'behind'
      ? 'bg-rose-500'
      : metrics.healthStatus === 'watch'
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  const containerBorderCls = metrics.isBehindSchedule
    ? 'border-rose-300 dark:border-rose-500/40 bg-rose-50/40 dark:bg-slate-800/50'
    : 'border-slate-200 dark:border-slate-700/60 bg-slate-100/90 dark:bg-slate-800/40';

  return (
    <div className={`w-full max-w-full box-border px-5 py-4 mb-6 border rounded-lg shadow-sm transition-colors ${containerBorderCls}`}>
      {/* Top Row: Sprint Title + Date Window + Countdown Badge + Daily Check-In Pill + Action Button */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-md font-semibold text-slate-900 dark:text-white">
                Active Sprint
              </h2>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeCls}`}>
                {metrics.isBehindSchedule ? (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                ) : metrics.healthStatus === 'on_track' || metrics.healthStatus === 'ahead' ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                ) : (
                  <TrendingUp className="w-3 h-3 shrink-0" />
                )}
                <span>{metrics.healthLabel}</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>{metrics.windowLabel}</span>
              </span>
              {metrics.hasValidDates && (
                <>
                  <span className="text-slate-400 dark:text-slate-600">•</span>
                  <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Day {metrics.elapsedDays} of {metrics.totalDays}
                  </span>
                </>
              )}
            </div>
          </div>

          {metrics.hasValidDates && (
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold border shadow-xs ${
                metrics.isOverdue
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                  : metrics.isCompleted
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : metrics.daysRemaining <= 2
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                  : 'bg-white dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
              }`}
              title="Calendar days remaining in the current active sprint"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{metrics.countdownLabel}</span>
            </div>
          )}

          {/* 2) Daily Sprint Check-In / Standup Prompt Badge with 1-click Daily Logs shortcut */}
          {currentUser && (
            <button
              type="button"
              onClick={onOpenDailyLogs}
              disabled={!onOpenDailyLogs}
              title={
                scorecard.hasLoggedTodayForSprint
                  ? "Today's Daily Log for active sprint tasks is submitted. Click to view Daily Logs."
                  : "Today's Daily Log for active sprint tasks is not yet submitted. Click to open Daily Logs."
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-all ${
                onOpenDailyLogs ? 'cursor-pointer hover:shadow-sm' : 'cursor-default'
              } ${
                logsLoading
                  ? 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                  : scorecard.hasLoggedTodayForSprint
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                  : scorecard.hasLoggedTodayAny
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35 hover:bg-rose-500/20'
              }`}
            >
              {scorecard.hasLoggedTodayForSprint ? (
                <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {logsLoading
                  ? 'Daily Check-In: Syncing…'
                  : scorecard.hasLoggedTodayForSprint
                  ? `Daily Check-In: Logged Today (${scorecard.todayLoggedCount})`
                  : scorecard.hasLoggedTodayAny
                  ? 'Sprint Check-In: Pending Active Task Log'
                  : "Today's Daily Log: Pending"}
              </span>
              {onOpenDailyLogs && (
                <span className="inline-flex items-center gap-0.5 underline underline-offset-2 ml-1 font-bold">
                  <span>Daily Logs</span>
                  <ArrowUpRight className="w-3 h-3 shrink-0" />
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageSprint && !metrics.hasValidDates && onConfigureSprint && (
            <button
              type="button"
              onClick={onConfigureSprint}
              className="px-3 py-1.5 rounded text-xs font-semibold border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer"
            >
              Set Sprint Dates
            </button>
          )}
          {onOpenSprintHistory && (
            <button
              type="button"
              onClick={onOpenSprintHistory}
              title="Open Sprint History & Velocity Archive for this project"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border bg-white dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600/60 transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Sprint History</span>
            </button>
          )}
          <button
            type="button"
            onClick={canManageSprint ? onCompleteSprint : undefined}
            disabled={!canManageSprint || !sprintConfig || sprintConfig.isCompleted}
            title={
              !canManageSprint
                ? 'Only the Project Manager can complete the active sprint'
                : !sprintConfig
                ? 'Configure a sprint first'
                : sprintConfig.isCompleted
                ? 'Sprint is already completed'
                : 'Complete sprint and move active tasks to Backlog'
            }
            className={`px-3 py-1.5 rounded text-xs font-medium border transition-colors ${
              !canManageSprint || !sprintConfig || sprintConfig.isCompleted
                ? 'bg-slate-200 dark:bg-slate-700/40 text-slate-500 dark:text-slate-500 border-slate-300 dark:border-slate-600/40 cursor-not-allowed'
                : 'bg-white dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-600/80 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600/60 cursor-pointer'
            }`}
          >
            Complete Active Sprint
          </button>
        </div>
      </div>

      {/* Bottom Row: Dual Time-Elapsed vs. Task Completion Progress Bar */}
      {metrics.hasValidDates ? (
        <div className="mt-4 pt-3.5 border-t border-slate-200/80 dark:border-slate-700/50 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Track 1: Sprint Time Elapsed */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Sprint Time Elapsed
                </span>
                <span className="font-mono font-bold text-sky-700 dark:text-sky-400">
                  {metrics.timeElapsedPct.toFixed(1)}%{' '}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    ({metrics.elapsedDays}/{metrics.totalDays}d)
                  </span>
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700/70 overflow-hidden">
                <div
                  className="h-full rounded-full bg-sky-500 transition-all duration-300"
                  style={{ width: `${metrics.timeElapsedPct}%` }}
                />
              </div>
            </div>

            {/* Track 2: Sprint Tasks Completed */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Sprint Tasks Completed
                </span>
                <span
                  className={`font-mono font-bold ${
                    metrics.isBehindSchedule
                      ? 'text-rose-600 dark:text-rose-400'
                      : metrics.healthStatus === 'watch'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {metrics.taskCompletionPct.toFixed(1)}%{' '}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    ({metrics.completedTasks}/{metrics.totalTasks} tasks)
                  </span>
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700/70 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${taskBarColor}`}
                  style={{ width: `${metrics.taskCompletionPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Early Schedule Warning / Pacing Callout */}
          {metrics.isBehindSchedule && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>Scope Behind Schedule:</strong> Sprint completion ({metrics.taskCompletionPct.toFixed(1)}%) trails elapsed sprint time ({metrics.timeElapsedPct.toFixed(1)}%) by{' '}
                <span className="font-mono font-bold">{metrics.lagPct.toFixed(1)}%</span> ({metrics.completedTasks} of {metrics.totalTasks} active sprint tasks Done).
              </span>
            </div>
          )}

          {metrics.healthStatus === 'watch' && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                <strong>Slightly Behind Pace:</strong> Task completion is trailing elapsed time by{' '}
                <span className="font-mono font-bold">{metrics.lagPct.toFixed(1)}%</span>.
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700/50 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            {canManageSprint
              ? 'No active sprint window configured for this workspace yet. Set sprint dates to track time elapsed vs. task completion.'
              : 'Waiting for Project Manager to configure an active sprint window.'}
          </span>
          <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
            Active Sprint Tasks: {metrics.completedTasks}/{metrics.totalTasks} Done ({metrics.taskCompletionPct.toFixed(1)}%)
          </span>
        </div>
      )}

      {/* 3) Personal Sprint Scorecard (Lightweight Widget for Logged-In Contributor / PM) */}
      {currentUser && (
        <div className="mt-3.5 pt-3 border-t border-slate-200/80 dark:border-slate-700/50">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-[var(--accent-gold,#eab308)]" />
              <span>Personal Sprint Scorecard ({currentUser.full_name || currentUser.name})</span>
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {/* Metric 1: Tasks Shipped */}
            <div className="px-3 py-2 rounded-md bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Tasks Shipped
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {scorecard.tasksShipped}/{scorecard.assignedTotal}
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  ({scorecard.shippedPct.toFixed(1)}%)
                </span>
              </div>
            </div>

            {/* Metric 2: Log Consistency % */}
            <div className="px-3 py-2 rounded-md bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Log Consistency
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span
                  className={`text-sm font-bold font-mono ${
                    scorecard.logConsistencyPct >= 80
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : scorecard.logConsistencyPct >= 50
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {logsLoading ? '—' : `${scorecard.logConsistencyPct.toFixed(1)}%`}
                </span>
                {!logsLoading && (
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {scorecard.sprintDaysElapsedInclusive > 0
                      ? `(${scorecard.loggedSprintDays}/${scorecard.sprintDaysElapsedInclusive}d)`
                      : `(${scorecard.loggedSprintDays}d logged)`}
                  </span>
                )}
              </div>
            </div>

            {/* Metric 3: Active Blockers */}
            <div className="px-3 py-2 rounded-md bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Active Blockers
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                {!logsLoading && scorecard.activeBlockersCount > 0 ? (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400">
                      {scorecard.activeBlockersCount} Active
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
                      {logsLoading ? '—' : '0 Clear'}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Metric 4: Next Upcoming Due Date */}
            <div className="px-3 py-2 rounded-md bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Next Upcoming Due
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                {scorecard.nextUpcomingDue ? (
                  <>
                    <span className="text-xs font-bold font-mono text-slate-800 dark:text-slate-100">
                      {scorecard.nextUpcomingDue.dateLabel}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        scorecard.nextUpcomingDue.isUrgent
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          : 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30'
                      }`}
                      title={scorecard.nextUpcomingDue.taskTitle}
                    >
                      {scorecard.nextUpcomingDue.badgeLabel}
                    </span>
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    None Scheduled
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

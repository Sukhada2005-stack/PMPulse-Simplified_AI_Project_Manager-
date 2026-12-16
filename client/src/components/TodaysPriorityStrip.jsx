import React from 'react';
import { Flame, Clock, X } from 'lucide-react';
import {
  getSprintTaskKey,
  getSprintTaskTitle,
  getSprintTaskUrgency,
} from '../utils/sprintMetrics';

export default function TodaysPriorityStrip({
  isOpen,
  focusedTasks = [],
  onClearFocus,
}) {
  if (!isOpen) return null;

  const urgentItems = focusedTasks
    .map((task) => ({ task, urgency: getSprintTaskUrgency(task) }))
    .filter(({ urgency }) => urgency.isOverdueOr48h)
    .sort((a, b) => a.urgency.sortRank - b.urgency.sortRank);

  return (
    <div className="w-full box-border px-4 py-3 mb-4 rounded-lg border border-amber-300/80 dark:border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/20 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
            <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>My Sprint Focus — Today&apos;s Priority Strip (&le; 48h)</span>
          </span>
          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30">
            {urgentItems.length} Urgent • {focusedTasks.length} Assigned
          </span>
        </div>

        {onClearFocus && (
          <button
            type="button"
            onClick={onClearFocus}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Show All Active Tasks</span>
          </button>
        )}
      </div>

      {urgentItems.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {urgentItems.map(({ task, urgency }) => {
            const keyLabel = getSprintTaskKey(task);
            const titleLabel = getSprintTaskTitle(task) || 'Untitled Task';
            const statusLabel = task.status || task['Status'] || 'To Do';
            const priorityLabel = task.priority || task['Priority'] || 'Medium';

            return (
              <div
                key={`${keyLabel}-${titleLabel}`}
                className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-white dark:bg-slate-900/90 border border-amber-200 dark:border-slate-700 shadow-xs max-w-full"
              >
                <span className="font-mono text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                  {keyLabel}
                </span>
                <span
                  className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate max-w-[220px]"
                  title={titleLabel}
                >
                  {titleLabel}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  {statusLabel}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  {priorityLabel}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${
                    urgency.bucket === 'overdue'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                      : urgency.bucket === 'today'
                      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40'
                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  }`}
                >
                  <Clock className="w-2.5 h-2.5 shrink-0" />
                  <span>{urgency.badgeLabel}</span>
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
          {focusedTasks.length === 0
            ? 'No active sprint tasks are currently assigned to you.'
            : `Showing all ${focusedTasks.length} active sprint task${focusedTasks.length === 1 ? '' : 's'} assigned to you — none are overdue or due within the next 48 hours.`}
        </p>
      )}
    </div>
  );
}

import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  User,
  Tag,
  CheckCircle2,
  AlertTriangle,
  Calendar,
} from 'lucide-react';
import {
  getInitials,
  getPriorityChipClasses,
  sortTasksByPriority,
} from '../utils/taskGrouping';

export function GroupFieldBadge({ field, value }) {
  if (field === 'assignee') {
    const isUnassigned = value === 'Unassigned';
    return (
      <span className="inline-flex items-center gap-2">
        <span
          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
            isUnassigned
              ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
              : 'bg-blue-600 text-white'
          }`}
        >
          {isUnassigned ? <User className="w-3.5 h-3.5" /> : getInitials(value)}
        </span>
        <span className="font-semibold text-sm text-slate-800 dark:text-slate-100">{value}</span>
      </span>
    );
  }

  if (field === 'priority') {
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${getPriorityChipClasses(value)}`}>
        <AlertTriangle className="w-3 h-3" />
        <span>{value}</span>
      </span>
    );
  }

  if (field === 'status') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>{value}</span>
      </span>
    );
  }

  if (field === 'dueDate') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
        <Calendar className="w-4 h-4 text-amber-500" />
        <span>{value}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-200/80 dark:bg-slate-700/80 text-slate-800 dark:text-slate-200">
      <Tag className="w-3 h-3 text-amber-500" />
      <span>{value}</span>
    </span>
  );
}

/**
 * Shared Jira-style collapsible horizontal Swimlanes component for Board & Backlog Board views.
 */
export default function TaskBoardSwimlanes({
  groups = [],
  boardColumns = [],
  collapsedMap = {},
  onToggleGroup,
  onDragOver,
  onDropInGroup,
  renderTaskCard,
  renderColumnFooter,
  isBacklog = false,
}) {
  if (!groups || groups.length === 0) {
    return (
      <div className="p-8 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400">
        No tasks match the current grouping and filter selection.
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${isBacklog ? 'opacity-90 hover:opacity-100 transition-opacity' : ''}`}>
      {groups.map(group => {
        const isCollapsed = Boolean(collapsedMap[group.key]);
        return (
          <div
            key={group.key}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 shadow-sm overflow-hidden"
          >
            {/* Swimlane Header */}
            <button
              type="button"
              onClick={() => onToggleGroup?.(group.key)}
              className="w-full px-4 py-2.5 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200/80 dark:border-slate-700/60 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                {isCollapsed ? (
                  <ChevronRight className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
                <GroupFieldBadge field={group.field} value={group.value} />
                <span className="bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold px-2 py-0.5 rounded-full">
                  {group.count}
                </span>
              </div>
              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                Sorted by Priority (Highest → Lowest)
              </span>
            </button>

            {/* Swimlane Columns */}
            {!isCollapsed && (
              <div className="flex gap-4 overflow-x-auto p-3.5 items-start">
                {boardColumns.map(column => {
                  const baseDropId = isBacklog
                    ? `backlog-${column.toLowerCase().replace(' ', '')}`
                    : column;
                  const cellTasks = sortTasksByPriority(
                    group.tasks.filter(t => (t.status || 'To Do') === column)
                  );

                  return (
                    <div
                      key={`${group.key}-${baseDropId}`}
                      onDragOver={onDragOver}
                      onDrop={(e) => onDropInGroup?.(e, baseDropId, column, group)}
                      className="min-w-[260px] w-[260px] bg-slate-50 dark:bg-slate-800/40 rounded-xl p-3 flex flex-col gap-2.5 border border-slate-200/60 dark:border-slate-700/30 shrink-0"
                    >
                      <div className="flex items-center gap-2">
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">{column}</h3>
                        <span className="bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400 text-[11px] px-1.5 py-0.5 rounded-full">
                          {cellTasks.length}
                        </span>
                      </div>

                      {cellTasks.length === 0 ? (
                        <div className="flex items-center justify-center text-center p-4 border-2 border-dashed border-slate-200/80 dark:border-slate-700/70 rounded-lg text-[11px] text-slate-400 dark:text-slate-500">
                          No work items
                        </div>
                      ) : (
                        cellTasks.map(task => renderTaskCard(task, baseDropId))
                      )}

                      {renderColumnFooter?.(column, group)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

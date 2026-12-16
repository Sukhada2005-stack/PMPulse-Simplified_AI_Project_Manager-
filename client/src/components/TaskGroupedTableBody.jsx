import React from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { GroupFieldBadge } from './TaskBoardSwimlanes';

/**
 * Shared collapsible group rows for Jira-style List & Backlog List tables.
 */
export default function TaskGroupedTableBody({
  groups = [],
  colSpan = 8,
  collapsedMap = {},
  onToggleGroup,
  renderTaskRow,
  onCreateInGroup,
}) {
  return groups.map(group => {
    const isCollapsed = Boolean(collapsedMap[group.key]);
    return (
      <React.Fragment key={group.key}>
        <tr className="bg-slate-50/90 dark:bg-slate-800/75 border-y border-slate-200 dark:border-slate-700/80 hover:bg-slate-100/90 dark:hover:bg-slate-800 transition-colors">
          <td colSpan={colSpan} className="px-4 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onToggleGroup?.(group.key)}
                  className="inline-flex items-center gap-2 cursor-pointer text-left"
                  title={isCollapsed ? 'Expand group' : 'Collapse group'}
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  )}
                  <GroupFieldBadge field={group.field} value={group.value} />
                </button>
                <span className="bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold px-2 py-0.5 rounded-full">
                  {group.count}
                </span>
                {onCreateInGroup && (
                  <button
                    type="button"
                    onClick={() => onCreateInGroup(group)}
                    className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    title={`Create task under ${group.label}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 hidden sm:inline">
                Priority: Highest → Lowest
              </span>
            </div>
          </td>
        </tr>
        {!isCollapsed && group.tasks.map((task, idx) => renderTaskRow(task, idx))}
      </React.Fragment>
    );
  });
}

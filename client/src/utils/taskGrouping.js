export const LIST_GROUP_FIELDS = [
  { id: 'assignee', label: 'Assignee' },
  { id: 'type', label: 'Task Type' },
  { id: 'status', label: 'Status' },
  { id: 'priority', label: 'Priority' },
  { id: 'dueDate', label: 'Due Date' },
];

export const BOARD_GROUP_FIELDS = [
  { id: 'assignee', label: 'Assignee' },
  { id: 'type', label: 'Task Type' },
  { id: 'priority', label: 'Priority' },
  { id: 'dueDate', label: 'Due Date' },
];

const PRIORITY_RANK = {
  highest: 0,
  high: 1,
  medium: 2,
  low: 3,
  lowest: 4,
};

const CANONICAL_PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

export function getPriorityRank(priority) {
  const key = String(priority || 'Medium').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PRIORITY_RANK, key) ? PRIORITY_RANK[key] : 2;
}

/**
 * Sort tasks by Priority descending in importance: Highest -> High -> Medium -> Low -> Lowest.
 * Preserves relative order for ties so existing list/board ordering stays deterministic.
 */
export function sortTasksByPriority(tasks = []) {
  return [...tasks].sort((a, b) => {
    const rankDiff = getPriorityRank(a?.priority ?? a?.Priority) - getPriorityRank(b?.priority ?? b?.Priority);
    return rankDiff;
  });
}

export function getTaskFieldDisplayValue(task, field) {
  if (!task) return '';
  switch (field) {
    case 'assignee': {
      const val = String(task.assignee || task.Responsible || '').trim();
      return val || 'Unassigned';
    }
    case 'type': {
      const val = String(task.type || task.Type || '').trim();
      return val || 'Task';
    }
    case 'status': {
      const val = String(task.status || task.Status || '').trim();
      return val || 'To Do';
    }
    case 'priority': {
      const raw = String(task.priority || task.Priority || 'Medium').trim();
      const canonical = CANONICAL_PRIORITIES.find(p => p.toLowerCase() === raw.toLowerCase());
      return canonical || raw || 'Medium';
    }
    case 'dueDate': {
      const raw = String(task.dueDate || task.due_date || task.Completed || '').trim();
      return raw ? raw.slice(0, 10) : 'No Due Date';
    }
    default:
      return '';
  }
}

export function getGroupFieldLabel(field) {
  const match = LIST_GROUP_FIELDS.find(f => f.id === field);
  return match ? match.label : '';
}

/**
 * Partition tasks into ordered, priority-sorted groups matching Jira List & Board swimlane semantics.
 */
export function groupTasksByField(tasks = [], groupBy, options = {}) {
  if (!groupBy) return [];

  const {
    includeEmptyAssignees = false,
    dynamicAssignees = [],
    taskTypes = ['Task', 'Bug', 'Epic'],
    taskStatuses = ['To Do', 'In Progress', 'In Review', 'Done'],
  } = options;

  const buckets = new Map();

  for (const task of tasks) {
    const val = getTaskFieldDisplayValue(task, groupBy);
    if (!buckets.has(val)) {
      buckets.set(val, []);
    }
    buckets.get(val).push(task);
  }

  // In Board swimlane mode for Assignee, ensure Unassigned / active team members appear cleanly like Jira
  if (includeEmptyAssignees && groupBy === 'assignee') {
    for (const member of dynamicAssignees) {
      const clean = String(member || '').trim();
      if (clean && !buckets.has(clean)) {
        buckets.set(clean, []);
      }
    }
    if (!buckets.has('Unassigned')) {
      buckets.set('Unassigned', []);
    }
  }

  let orderedKeys = Array.from(buckets.keys());

  if (groupBy === 'priority') {
    orderedKeys.sort((a, b) => {
      const diff = getPriorityRank(a) - getPriorityRank(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  } else if (groupBy === 'status') {
    const statusOrder = taskStatuses.map(s => s.toLowerCase());
    orderedKeys.sort((a, b) => {
      const ia = statusOrder.indexOf(a.toLowerCase());
      const ib = statusOrder.indexOf(b.toLowerCase());
      const ra = ia === -1 ? 999 : ia;
      const rb = ib === -1 ? 999 : ib;
      return ra !== rb ? ra - rb : a.localeCompare(b);
    });
  } else if (groupBy === 'type') {
    const typeOrder = taskTypes.map(t => t.toLowerCase());
    orderedKeys.sort((a, b) => {
      const ia = typeOrder.indexOf(a.toLowerCase());
      const ib = typeOrder.indexOf(b.toLowerCase());
      const ra = ia === -1 ? 999 : ia;
      const rb = ib === -1 ? 999 : ib;
      return ra !== rb ? ra - rb : a.localeCompare(b);
    });
  } else if (groupBy === 'assignee') {
    orderedKeys.sort((a, b) => {
      if (a === 'Unassigned') return 1;
      if (b === 'Unassigned') return -1;
      const countDiff = (buckets.get(b)?.length || 0) - (buckets.get(a)?.length || 0);
      return countDiff !== 0 ? countDiff : a.localeCompare(b);
    });
  } else if (groupBy === 'dueDate') {
    orderedKeys.sort((a, b) => {
      if (a === 'No Due Date') return 1;
      if (b === 'No Due Date') return -1;
      return a.localeCompare(b);
    });
  }

  return orderedKeys.map(val => {
    const sortedTasks = sortTasksByPriority(buckets.get(val) || []);
    return {
      key: `${groupBy}:${val}`,
      field: groupBy,
      value: val,
      label: val,
      count: sortedTasks.length,
      tasks: sortedTasks,
    };
  });
}

export function getInitials(name) {
  const clean = String(name || '').trim();
  if (!clean || clean === 'Unassigned') return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getPriorityChipClasses(priority) {
  switch (String(priority || '').trim().toLowerCase()) {
    case 'highest':
      return 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30';
    case 'high':
      return 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30';
    case 'medium':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'low':
      return 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30';
    case 'lowest':
      return 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30';
    default:
      return 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30';
  }
}

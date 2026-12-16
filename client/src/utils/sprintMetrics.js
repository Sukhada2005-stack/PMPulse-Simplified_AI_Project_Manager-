const MS_PER_DAY = 86_400_000;

const MONTH_INDEX = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export const SPRINT_DONE_STATUSES = new Set([
  'done',
  'completed',
  'complete',
  'closed',
  'finished',
]);

export const normalizeSprintTaskTitle = (str) => {
  if (!str) return '';
  return String(str)
    .trim()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase();
};

export const getSprintTaskTitle = (task) =>
  task?.title ||
  task?.['Issue / Task / Enhancement'] ||
  task?.task ||
  task?.taskName ||
  task?.description ||
  '';

export const isSprintTaskDone = (task) => {
  const status = String(task?.status || task?.['Status'] || '')
    .trim()
    .toLowerCase();
  return SPRINT_DONE_STATUSES.has(status);
};

/**
 * Normalizes any timestamp, Date, ISO date string, DD/MM/YYYY, or "DD Mon YYYY"
 * string into local calendar midnight (ms) to prevent timezone or hour-of-day
 * off-by-one drift.
 */
export const parseCalendarDateMidnight = (val) => {
  if (val == null || val === '' || val === '—' || val === '-') return null;

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    return new Date(val.getFullYear(), val.getMonth(), val.getDate()).getTime();
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    if (isNaN(d.getTime())) return null;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // YYYY-MM-DD (or YYYY-MM-DDTHH:mm...) -> parse calendar date directly in local TZ
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    return new Date(y, m, d).getTime();
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyNumMatch = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyNumMatch) {
    const d = parseInt(dmyNumMatch[1], 10);
    const m = parseInt(dmyNumMatch[2], 10) - 1;
    const y = parseInt(dmyNumMatch[3], 10);
    return new Date(y, m, d).getTime();
  }

  // "16 Dec 2026" or "07 Sept 2026"
  const dmyTextMatch = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmyTextMatch) {
    const d = parseInt(dmyTextMatch[1], 10);
    const monthKey = dmyTextMatch[2].toLowerCase();
    const y = parseInt(dmyTextMatch[3], 10);
    if (Object.prototype.hasOwnProperty.call(MONTH_INDEX, monthKey)) {
      return new Date(y, MONTH_INDEX[monthKey], d).getTime();
    }
  }

  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
};

const round1 = (num) => Math.round(num * 10) / 10;

/**
 * Deduplicates active sprint tasks across List & Board views so tasks shown in
 * both surfaces are counted only once, preferring the completed status if one
 * synced view already marked the task Done.
 */
export const dedupeActiveSprintTasks = (tasks = []) => {
  if (!Array.isArray(tasks) || tasks.length === 0) return [];
  const merged = [];
  const keyToIdx = new Map();

  tasks.forEach((task) => {
    if (!task) return;
    const identifiers = [];
    if (task.serverId != null && task.serverId !== '') {
      identifiers.push(`id:${String(task.serverId)}`);
    }
    if (task.id != null && task.id !== '') {
      identifiers.push(`id:${String(task.id)}`);
    }
    const rawKey = String(task.key || task.task_key || '').trim().toLowerCase();
    if (rawKey) {
      identifiers.push(`key:${rawKey}`);
    }
    const normTitle = normalizeSprintTaskTitle(getSprintTaskTitle(task));
    if (normTitle) {
      identifiers.push(`title:${normTitle}`);
    }

    let existingIdx = -1;
    for (const ident of identifiers) {
      if (keyToIdx.has(ident)) {
        existingIdx = keyToIdx.get(ident);
        break;
      }
    }

    if (existingIdx >= 0) {
      const prev = merged[existingIdx];
      const nextIsDone = isSprintTaskDone(task);
      const prevIsDone = isSprintTaskDone(prev);
      const combined = nextIsDone && !prevIsDone ? { ...prev, ...task } : { ...task, ...prev };
      merged[existingIdx] = combined;
      identifiers.forEach((ident) => keyToIdx.set(ident, existingIdx));
    } else {
      const idx = merged.length;
      merged.push(task);
      identifiers.forEach((ident) => keyToIdx.set(ident, idx));
    }
  });

  return merged;
};

/**
 * Computes exact Active Sprint countdown, % time elapsed, % tasks completed,
 * and early behind-schedule risk diagnostics.
 */
export const computeSprintMetrics = (sprintConfig, activeTasks = [], nowInput = new Date()) => {
  const uniqueTasks = dedupeActiveSprintTasks(activeTasks);
  const totalTasks = uniqueTasks.length;
  const completedTasks = uniqueTasks.filter(isSprintTaskDone).length;
  const taskCompletionPct = totalTasks > 0 ? round1((completedTasks / totalTasks) * 100) : 0;

  if (!sprintConfig) {
    return {
      hasConfig: false,
      hasValidDates: false,
      isCompleted: false,
      isOverdue: false,
      isUpcoming: false,
      startLabel: 'Not Configured',
      endLabel: '—',
      windowLabel: 'No Active Sprint Configured',
      totalDays: 0,
      elapsedDays: 0,
      daysRemaining: 0,
      daysOverdue: 0,
      daysUntilStart: 0,
      timeElapsedPct: 0,
      totalTasks,
      completedTasks,
      taskCompletionPct,
      scheduleDelta: 0,
      lagPct: 0,
      healthStatus: 'unconfigured',
      healthLabel: 'Not Configured',
      countdownLabel: 'No Active Sprint',
      isBehindSchedule: false,
    };
  }

  const endDay = parseCalendarDateMidnight(
    sprintConfig.endDateISO ?? sprintConfig.endTimestamp ?? sprintConfig.end
  );
  let startDay = parseCalendarDateMidnight(
    sprintConfig.startDateISO ?? sprintConfig.startTimestamp ?? sprintConfig.start
  );

  if (startDay == null && endDay != null && sprintConfig.weeks) {
    const endD = new Date(endDay);
    endD.setDate(endD.getDate() - Number(sprintConfig.weeks) * 7);
    startDay = endD.getTime();
  }

  const nowMidnight = parseCalendarDateMidnight(nowInput) ?? parseCalendarDateMidnight(new Date());
  const isCompleted = Boolean(sprintConfig.isCompleted);

  if (startDay == null || endDay == null || endDay < startDay) {
    return {
      hasConfig: true,
      hasValidDates: false,
      isCompleted,
      isOverdue: false,
      isUpcoming: false,
      startLabel: sprintConfig.start || '—',
      endLabel: sprintConfig.end || '—',
      windowLabel: sprintConfig.start && sprintConfig.end ? `${sprintConfig.start} — ${sprintConfig.end}` : 'Sprint Window Unavailable',
      totalDays: 0,
      elapsedDays: 0,
      daysRemaining: 0,
      daysOverdue: 0,
      daysUntilStart: 0,
      timeElapsedPct: isCompleted ? 100 : 0,
      totalTasks,
      completedTasks,
      taskCompletionPct,
      scheduleDelta: 0,
      lagPct: 0,
      healthStatus: isCompleted ? 'completed' : 'unconfigured',
      healthLabel: isCompleted ? 'Completed' : 'Dates Pending',
      countdownLabel: isCompleted ? 'Completed' : 'Dates Pending',
      isBehindSchedule: false,
    };
  }

  const totalDays = Math.max(1, Math.round((endDay - startDay) / MS_PER_DAY));
  const completedMidnight = isCompleted && sprintConfig.completedAt
    ? parseCalendarDateMidnight(sprintConfig.completedAt)
    : null;
  const referenceDay = isCompleted && completedMidnight != null ? completedMidnight : nowMidnight;

  const daysUntilStart = Math.max(0, Math.round((startDay - referenceDay) / MS_PER_DAY));
  const rawElapsed = Math.round((referenceDay - startDay) / MS_PER_DAY);
  const elapsedDays = Math.min(totalDays, Math.max(0, rawElapsed));
  const daysRemaining = isCompleted ? 0 : Math.max(0, Math.round((endDay - referenceDay) / MS_PER_DAY));
  const daysOverdue = isCompleted ? 0 : Math.max(0, Math.round((referenceDay - endDay) / MS_PER_DAY));
  const isOverdue = !isCompleted && daysOverdue > 0;
  const isUpcoming = !isCompleted && daysUntilStart > 0;

  const timeElapsedPct = isCompleted && completedMidnight == null
    ? 100
    : round1(Math.min(1, Math.max(0, elapsedDays / totalDays)) * 100);

  const scheduleDelta = round1(taskCompletionPct - timeElapsedPct);
  const lagPct = round1(timeElapsedPct - taskCompletionPct);

  let healthStatus = 'on_track';
  let healthLabel = 'On Track';

  if (isCompleted) {
    healthStatus = 'completed';
    healthLabel = 'Completed';
  } else if (isUpcoming) {
    healthStatus = 'scheduled';
    healthLabel = 'Upcoming';
  } else if (totalTasks === 0) {
    healthStatus = 'empty';
    healthLabel = 'No Sprint Tasks';
  } else if (isOverdue && taskCompletionPct < 100) {
    healthStatus = 'overdue';
    healthLabel = 'Overdue';
  } else if (timeElapsedPct > 0 && lagPct >= 15) {
    healthStatus = 'behind';
    healthLabel = 'Behind Schedule';
  } else if (timeElapsedPct > 0 && lagPct >= 5) {
    healthStatus = 'watch';
    healthLabel = 'Slightly Behind';
  } else if (scheduleDelta >= 5) {
    healthStatus = 'ahead';
    healthLabel = 'Ahead of Pace';
  }

  let countdownLabel = '';
  if (isCompleted) {
    countdownLabel = 'Sprint Completed';
  } else if (isUpcoming) {
    countdownLabel = `Starts in ${daysUntilStart} ${daysUntilStart === 1 ? 'Day' : 'Days'}`;
  } else if (isOverdue) {
    countdownLabel = `0 Days Remaining (${daysOverdue}d Overdue)`;
  } else if (daysRemaining === 0) {
    countdownLabel = '0 Days Remaining (Ends Today)';
  } else {
    countdownLabel = `${daysRemaining} ${daysRemaining === 1 ? 'Day' : 'Days'} Remaining`;
  }

  const startLabel = sprintConfig.start || new Date(startDay).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const endLabel = sprintConfig.end || new Date(endDay).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  return {
    hasConfig: true,
    hasValidDates: true,
    isCompleted,
    isOverdue,
    isUpcoming,
    startLabel,
    endLabel,
    windowLabel: `${startLabel} — ${endLabel}${isCompleted ? ' (Completed)' : ''}`,
    totalDays,
    elapsedDays,
    daysRemaining,
    daysOverdue,
    daysUntilStart,
    timeElapsedPct,
    totalTasks,
    completedTasks,
    taskCompletionPct,
    scheduleDelta,
    lagPct,
    healthStatus,
    healthLabel,
    countdownLabel,
    isBehindSchedule: healthStatus === 'behind' || healthStatus === 'overdue',
  };
};

export const getSprintTaskDueRaw = (task) => {
  const raw = task?.dueDate ?? task?.due_date ?? task?.['Completed'] ?? task?.end_date ?? '';
  return raw && raw !== '—' && raw !== '-' ? raw : '';
};

export const getSprintTaskKey = (task) =>
  task?.key || task?.task_key || (task?.id != null ? `TASK-${task.id}` : '');

const cleanPersonName = (val) =>
  String(val || '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export const isSprintTaskAssignedToUser = (task, currentUser) => {
  if (!task || !currentUser) return false;
  const userId = currentUser.id;
  const userName = cleanPersonName(currentUser.full_name || currentUser.name || '');
  const userEmail = String(currentUser.email || '').trim().toLowerCase();

  if (task.assignee_id != null && userId != null && String(task.assignee_id) === String(userId)) {
    return true;
  }
  if (
    currentUser.user_type !== 'pm' &&
    task.user_id != null &&
    userId != null &&
    String(task.user_id) === String(userId)
  ) {
    return true;
  }
  if (
    Array.isArray(task.assignee_ids) &&
    userId != null &&
    task.assignee_ids.some((aid) => String(aid) === String(userId))
  ) {
    return true;
  }

  const candidates = [];
  if (task.assignee) candidates.push(String(task.assignee));
  if (task['Responsible']) candidates.push(String(task['Responsible']));
  if (task.assigned_to) candidates.push(String(task.assigned_to));
  if (Array.isArray(task.assignees)) {
    task.assignees.forEach((a) => {
      if (typeof a === 'string') candidates.push(a);
      else if (a && (a.full_name || a.name)) candidates.push(a.full_name || a.name);
    });
  }

  return candidates.some((cand) => {
    const trimmed = cand.trim().toLowerCase();
    if (!trimmed || trimmed === 'unassigned') return false;
    if (userEmail && trimmed === userEmail) return true;
    if (userId != null && trimmed === String(userId)) return true;
    const cleaned = cleanPersonName(cand);
    if (!userName || !cleaned) return false;
    if (cleaned === userName) return true;
    if (cleaned.includes(',')) {
      return cleaned.split(',').map((part) => part.trim()).some((part) => part === userName);
    }
    return false;
  });
};

export const getSprintTaskUrgency = (task, nowInput = new Date()) => {
  const done = isSprintTaskDone(task);
  const dueRaw = getSprintTaskDueRaw(task);
  const dueDay = parseCalendarDateMidnight(dueRaw);
  const todayDay = parseCalendarDateMidnight(nowInput) ?? parseCalendarDateMidnight(new Date());

  if (done) {
    return {
      isUrgent: false,
      isOverdueOr48h: false,
      bucket: 'done',
      badgeLabel: 'Done',
      sortRank: 99,
      diffDays: dueDay != null ? Math.round((dueDay - todayDay) / MS_PER_DAY) : null,
      dueDay,
      dueLabel: dueDay != null ? new Date(dueDay).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
    };
  }

  if (dueDay == null) {
    return {
      isUrgent: false,
      isOverdueOr48h: false,
      bucket: 'none',
      badgeLabel: '',
      sortRank: 50,
      diffDays: null,
      dueDay: null,
      dueLabel: '—',
    };
  }

  const diffDays = Math.round((dueDay - todayDay) / MS_PER_DAY);
  const dueLabel = new Date(dueDay).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      isUrgent: true,
      isOverdueOr48h: true,
      bucket: 'overdue',
      badgeLabel: `Overdue ${overdueDays}d`,
      sortRank: 0,
      diffDays,
      dueDay,
      dueLabel,
    };
  }

  if (diffDays === 0) {
    return {
      isUrgent: true,
      isOverdueOr48h: true,
      bucket: 'today',
      badgeLabel: 'Due Today',
      sortRank: 1,
      diffDays,
      dueDay,
      dueLabel,
    };
  }

  if (diffDays === 1) {
    return {
      isUrgent: true,
      isOverdueOr48h: true,
      bucket: '48h',
      badgeLabel: 'Due Tomorrow',
      sortRank: 2,
      diffDays,
      dueDay,
      dueLabel,
    };
  }

  if (diffDays === 2) {
    return {
      isUrgent: true,
      isOverdueOr48h: true,
      bucket: '48h',
      badgeLabel: 'Due in 48h',
      sortRank: 3,
      diffDays,
      dueDay,
      dueLabel,
    };
  }

  return {
    isUrgent: false,
    isOverdueOr48h: false,
    bucket: 'later',
    badgeLabel: `${diffDays}d left`,
    sortRank: 10 + Math.min(diffDays, 35),
    diffDays,
    dueDay,
    dueLabel,
  };
};

export const filterAndPinSprintFocusTasks = (tasks = [], currentUser, nowInput = new Date()) => {
  if (!Array.isArray(tasks) || !currentUser) return [];
  return tasks
    .filter((t) => isSprintTaskAssignedToUser(t, currentUser))
    .map((t, idx) => ({
      task: t,
      idx,
      rank: getSprintTaskUrgency(t, nowInput).sortRank,
    }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
    .map((entry) => entry.task);
};

const getLocalYMD = (dateInput = new Date()) => {
  const midnight = parseCalendarDateMidnight(dateInput);
  const d = midnight != null ? new Date(midnight) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const computePersonalSprintScorecard = (
  sprintConfig,
  activeTasks = [],
  projectLogs = [],
  currentUser = null,
  nowInput = new Date()
) => {
  const uniqueActive = dedupeActiveSprintTasks(activeTasks);
  const myActiveTasks = currentUser
    ? uniqueActive.filter((t) => isSprintTaskAssignedToUser(t, currentUser))
    : [];

  const assignedTotal = myActiveTasks.length;
  const tasksShipped = myActiveTasks.filter(isSprintTaskDone).length;
  const shippedPct = assignedTotal > 0 ? round1((tasksShipped / assignedTotal) * 100) : 0;

  const urgentTasks = myActiveTasks
    .map((task) => ({ task, urgency: getSprintTaskUrgency(task, nowInput) }))
    .filter(({ urgency }) => urgency.isOverdueOr48h)
    .sort((a, b) => a.urgency.sortRank - b.urgency.sortRank || (a.urgency.dueDay ?? 0) - (b.urgency.dueDay ?? 0));

  const todayMidnight = parseCalendarDateMidnight(nowInput) ?? parseCalendarDateMidnight(new Date());
  const todayLocal = getLocalYMD(nowInput);
  const todayUTC = (nowInput instanceof Date ? nowInput : new Date(todayMidnight)).toISOString().split('T')[0];

  const myTaskIds = new Set();
  const myTaskTitles = new Set();
  myActiveTasks.forEach((t) => {
    if (t.serverId != null) myTaskIds.add(String(t.serverId));
    if (t.id != null) myTaskIds.add(String(t.id));
    const nt = normalizeSprintTaskTitle(getSprintTaskTitle(t));
    if (nt) myTaskTitles.add(nt);
  });

  const allActiveIds = new Set();
  const allActiveTitles = new Set();
  const activeTaskByIdOrTitle = new Map();
  uniqueActive.forEach((t) => {
    if (t.serverId != null) {
      allActiveIds.add(String(t.serverId));
      activeTaskByIdOrTitle.set(`id:${String(t.serverId)}`, t);
    }
    if (t.id != null) {
      allActiveIds.add(String(t.id));
      activeTaskByIdOrTitle.set(`id:${String(t.id)}`, t);
    }
    const nt = normalizeSprintTaskTitle(getSprintTaskTitle(t));
    if (nt) {
      allActiveTitles.add(nt);
      activeTaskByIdOrTitle.set(`title:${nt}`, t);
    }
  });

  const safeLogs = Array.isArray(projectLogs) ? projectLogs : [];

  const isLogForMyActiveSprintTask = (log) =>
    myTaskIds.has(String(log.task_id)) ||
    myTaskTitles.has(normalizeSprintTaskTitle(log.task_title));

  const isLogForAnyActiveSprintTask = (log) =>
    allActiveIds.has(String(log.task_id)) ||
    allActiveTitles.has(normalizeSprintTaskTitle(log.task_title));

  const todayLogs = safeLogs.filter((l) => {
    const ld = parseCalendarDateMidnight(l.log_date);
    const rawDate = String(l.log_date || '').slice(0, 10);
    return ld === todayMidnight || rawDate === todayLocal || rawDate === todayUTC;
  });

  const todaySprintLogs = todayLogs.filter(
    (l) => isLogForMyActiveSprintTask(l) || isLogForAnyActiveSprintTask(l)
  );

  const hasLoggedTodayAny = todayLogs.length > 0;
  const hasLoggedTodayForSprint =
    todaySprintLogs.length > 0 || (myActiveTasks.length === 0 && hasLoggedTodayAny);

  // Sprint bounds for Log Consistency %
  const endDay = sprintConfig
    ? parseCalendarDateMidnight(sprintConfig.endDateISO ?? sprintConfig.endTimestamp ?? sprintConfig.end)
    : null;
  let startDay = sprintConfig
    ? parseCalendarDateMidnight(sprintConfig.startDateISO ?? sprintConfig.startTimestamp ?? sprintConfig.start)
    : null;
  if (startDay == null && endDay != null && sprintConfig?.weeks) {
    const d = new Date(endDay);
    d.setDate(d.getDate() - Number(sprintConfig.weeks) * 7);
    startDay = d.getTime();
  }

  let sprintDaysElapsedInclusive = 0;
  let loggedSprintDays = 0;
  let logConsistencyPct = 0;

  if (startDay != null && endDay != null && endDay >= startDay) {
    const completedMidnight = sprintConfig?.isCompleted && sprintConfig?.completedAt
      ? parseCalendarDateMidnight(sprintConfig.completedAt)
      : null;
    const refDay = completedMidnight ?? todayMidnight;
    if (refDay >= startDay) {
      const windowEnd = Math.min(refDay, endDay);
      sprintDaysElapsedInclusive = Math.max(1, Math.round((windowEnd - startDay) / MS_PER_DAY) + 1);
      const distinctDays = new Set();
      safeLogs.forEach((l) => {
        const ld = parseCalendarDateMidnight(l.log_date);
        if (ld != null && ld >= startDay && ld <= windowEnd) {
          distinctDays.add(ld);
        }
      });
      loggedSprintDays = distinctDays.size;
      logConsistencyPct = Math.min(100, round1((loggedSprintDays / sprintDaysElapsedInclusive) * 100));
    }
  } else {
    const distinctAllDays = new Set();
    safeLogs.forEach((l) => {
      const ld = parseCalendarDateMidnight(l.log_date);
      if (ld != null) distinctAllDays.add(ld);
    });
    loggedSprintDays = distinctAllDays.size;
    logConsistencyPct = loggedSprintDays > 0 ? 100 : 0;
  }

  // Active unresolved blockers (latest log per task where has_worked === 0 and task not Done)
  const latestLogByTaskKey = new Map();
  safeLogs.forEach((l) => {
    const key = l.task_id != null ? `id:${String(l.task_id)}` : `title:${normalizeSprintTaskTitle(l.task_title)}`;
    const existing = latestLogByTaskKey.get(key);
    if (!existing) {
      latestLogByTaskKey.set(key, l);
      return;
    }
    const existingDay = parseCalendarDateMidnight(existing.log_date) ?? 0;
    const nextDay = parseCalendarDateMidnight(l.log_date) ?? 0;
    if (nextDay > existingDay || (nextDay === existingDay && Number(l.id || 0) > Number(existing.id || 0))) {
      latestLogByTaskKey.set(key, l);
    }
  });

  let activeBlockersCount = 0;
  latestLogByTaskKey.forEach((latestLog) => {
    if (Number(latestLog.has_worked) !== 0) return;
    const matchedActive =
      activeTaskByIdOrTitle.get(`id:${String(latestLog.task_id)}`) ||
      activeTaskByIdOrTitle.get(`title:${normalizeSprintTaskTitle(latestLog.task_title)}`);

    const ld = parseCalendarDateMidnight(latestLog.log_date);
    const withinActiveSprintWindow =
      startDay != null && endDay != null && ld != null && ld >= startDay && ld <= endDay;

    if (!matchedActive && !withinActiveSprintWindow && uniqueActive.length > 0) return;

    const activeDone = matchedActive ? isSprintTaskDone(matchedActive) : false;
    const dbDone = SPRINT_DONE_STATUSES.has(String(latestLog.task_status || '').trim().toLowerCase());
    if (!activeDone && !dbDone) {
      activeBlockersCount += 1;
    }
  });

  // Next Upcoming Due Date among incomplete assigned active sprint tasks
  const incompleteWithDue = myActiveTasks
    .filter((t) => !isSprintTaskDone(t))
    .map((t) => ({ task: t, urgency: getSprintTaskUrgency(t, nowInput) }))
    .filter(({ urgency }) => urgency.dueDay != null);

  const futureDue = incompleteWithDue
    .filter(({ urgency }) => urgency.diffDays >= 0)
    .sort((a, b) => a.urgency.dueDay - b.urgency.dueDay);

  const overdueDue = incompleteWithDue
    .filter(({ urgency }) => urgency.diffDays < 0)
    .sort((a, b) => a.urgency.dueDay - b.urgency.dueDay);

  const chosenNext = futureDue[0] || overdueDue[0] || null;
  const nextUpcomingDue = chosenNext
    ? {
        dateLabel: chosenNext.urgency.dueLabel,
        badgeLabel: chosenNext.urgency.badgeLabel,
        isUrgent: chosenNext.urgency.isOverdueOr48h,
        taskKey: getSprintTaskKey(chosenNext.task),
        taskTitle: getSprintTaskTitle(chosenNext.task),
      }
    : null;

  return {
    assignedTotal,
    tasksShipped,
    shippedPct,
    urgentTasks,
    dueSoonCount: urgentTasks.length,
    hasLoggedTodayForSprint,
    hasLoggedTodayAny,
    todayLoggedCount: todaySprintLogs.length || todayLogs.length,
    logConsistencyPct,
    loggedSprintDays,
    sprintDaysElapsedInclusive,
    activeBlockersCount,
    nextUpcomingDue,
  };
};

export const computeSprintVelocitySummary = (archives = []) => {
  const safeArchives = Array.isArray(archives) ? archives : [];
  const totalSprints = safeArchives.length;
  if (totalSprints === 0) {
    return {
      totalSprints: 0,
      avgCompletionPct: 0,
      totalPlanned: 0,
      totalCompleted: 0,
      totalRollover: 0,
      avgRollover: 0,
    };
  }

  let totalPlanned = 0;
  let totalCompleted = 0;
  let totalRollover = 0;
  let pctSum = 0;

  safeArchives.forEach((a) => {
    totalPlanned += Number(a.planned_tasks || 0);
    totalCompleted += Number(a.completed_tasks || 0);
    totalRollover += Number(a.rollover_tasks || 0);
    pctSum += Number(a.completion_pct || 0);
  });

  return {
    totalSprints,
    avgCompletionPct: round1(pctSum / totalSprints),
    totalPlanned,
    totalCompleted,
    totalRollover,
    avgRollover: round1(totalRollover / totalSprints),
  };
};



import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  FolderGit2,
  Users,
  Calendar,
  ChevronDown,
  ChevronUp,
  Loader2,
  Clock,
  AlertTriangle,
  Mail,
  Activity,
  CheckCircle2,
  Flame,
  Layers,
  UserX,
  RefreshCw,
} from 'lucide-react';
import { api } from '../services/api';
import { PriorityBadge, CategoryBadge } from './OtherWorkspaces';
import { computeSprintMetrics } from '../utils/sprintMetrics';

const getSafeStorage = (key, fallback) => {
  if (typeof window === 'undefined') return fallback;
  try {
    const item = window.localStorage.getItem(key);
    return item ? JSON.parse(item) : fallback;
  } catch (error) {
    console.error(`Error reading localStorage key "${key}":`, error);
    return fallback;
  }
};

/* ── Status badge matching project cards in Project Archives ── */
function StatusBadge({ status }) {
  const s = (status || 'active').toLowerCase();
  let cls = 'lozenge ';
  let label = status || 'Active';

  if (s === 'active') {
    cls += 'lozenge-success';
    label = 'Active';
  } else if (s === 'completed' || s === 'complete') {
    cls += 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30';
    label = 'Complete';
  } else if (s === 'inactive') {
    cls += 'bg-slate-100 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600';
    label = 'Inactive';
  } else if (s === 'in-review' || s === 'in_review') {
    cls += 'lozenge-warn';
    label = 'In-Review';
  } else if (s === 'archived') {
    cls += 'lozenge-default';
    label = 'Archived';
  } else {
    cls += 'lozenge-success';
  }

  return <span className={cls}>{label}</span>;
}

const parseDate = (val) => {
  if (!val || val === '—' || val === '-') return null;
  if (typeof val === 'number') {
    if (val > 25000 && val < 60000) return new Date((val - 25569) * 86400 * 1000);
    return new Date(val);
  }
  const s = String(val).trim();
  if (!isNaN(Number(s)) && Number(s) > 25000 && Number(s) < 60000) {
    return new Date((Number(s) - 25569) * 86400 * 1000);
  }
  const parts = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (parts) {
    const day = parseInt(parts[1], 10);
    const month = parseInt(parts[2], 10) - 1;
    const year = parseInt(parts[3], 10);
    return new Date(year, month, day);
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

const DONE_SET = new Set(['Done', 'Completed', 'Remove', 'completed', 'archived', 'Archived', 'Complete']);
const COMPLETION_LOWER_SET = new Set(['done', 'completed', 'complete', 'closed', 'finished']);
const DONE_LOWER_SET = new Set(['done', 'completed', 'complete', 'closed', 'finished', 'archived', 'remove']);

const normalizeTaskTitle = (str) => {
  if (!str) return '';
  return String(str)
    .trim()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase();
};

const getTaskTitleText = (t) =>
  t?.title || t?.['Issue / Task / Enhancement'] || t?.task || t?.taskName || t?.description || '';

const getTaskDueValue = (t) => {
  if (!t) return null;
  if (t.dueDate && t.dueDate !== '—') return t.dueDate;
  if (t.due_date && t.due_date !== '—') return t.due_date;
  if (t['Completed'] && t['Completed'] !== '—') return t['Completed'];
  return null;
};

const getTaskKeyValue = (t) => {
  const k = t?.key ?? t?.task_key;
  return k != null && String(k).trim() !== '' ? String(k).trim().toLowerCase() : '';
};

const buildCanonicalProjectTasks = (proj) => {
  const wsId = proj?.id;
  const rawDbTasks = Array.isArray(proj?.tasks) ? proj.tasks : [];

  const localWorkspaceTasks = wsId != null ? getSafeStorage(`pmpulse_workspaceTasks_${wsId}`, []) : [];
  const localListTasks = wsId != null ? getSafeStorage(`pmpulse_listTasks_${wsId}`, []) : [];
  const localBoardTasks = wsId != null ? getSafeStorage(`pmpulse_boardTasks_${wsId}`, []) : [];
  const localSprintTasks = wsId != null ? getSafeStorage(`pmpulse_sprintBacklogTasks_${wsId}`, []) : [];
  const localBoardBacklogTasks = wsId != null ? getSafeStorage(`pmpulse_boardBacklogTasks_${wsId}`, []) : [];

  // Deduplicate ordered local buckets so active/backlog edits take precedence over cached workspaceTasks
  const dedupeLocal = (arr) => {
    const seenIds = new Set();
    const seenKeys = new Set();
    const seenTitles = new Set();
    const result = [];
    (arr || []).forEach(t => {
      if (!t) return;
      const tid = t.id != null ? String(t.id) : '';
      const tkey = getTaskKeyValue(t);
      const ttitle = normalizeTaskTitle(getTaskTitleText(t));
      if ((tid && seenIds.has(tid)) || (tkey && seenKeys.has(tkey)) || (ttitle && seenTitles.has(ttitle))) {
        return;
      }
      if (tid) seenIds.add(tid);
      if (tkey) seenKeys.add(tkey);
      if (ttitle) seenTitles.add(ttitle);
      result.push(t);
    });
    return result;
  };

  const orderedLocalTasks = dedupeLocal([
    ...localListTasks,
    ...localBoardTasks,
    ...localSprintTasks,
    ...localBoardBacklogTasks,
    ...localWorkspaceTasks,
  ]);

  const localTaskMap = new Map();
  orderedLocalTasks.forEach(t => {
    if (t.id != null) localTaskMap.set(String(t.id), t);
    const tkey = getTaskKeyValue(t);
    if (tkey) localTaskMap.set(`key:${tkey}`, t);
    const ttitle = normalizeTaskTitle(getTaskTitleText(t));
    if (ttitle) localTaskMap.set(`title:${ttitle}`, t);
  });

  const mergeTask = (task) => {
    const tkey = getTaskKeyValue(task);
    const ttitle = normalizeTaskTitle(getTaskTitleText(task));
    const local =
      (task.id != null ? localTaskMap.get(String(task.id)) : null) ||
      (tkey ? localTaskMap.get(`key:${tkey}`) : null) ||
      (ttitle ? localTaskMap.get(`title:${ttitle}`) : null);

    const merged = local ? { ...task, ...local } : { ...task };

    // Preserve DB assignees if local copy has no explicit assignee field
    const hasLocalAssignee =
      local &&
      (local.assignee !== undefined ||
        local['Responsible'] !== undefined ||
        local.assignee_id !== undefined ||
        local.user_id !== undefined);
    if (!hasLocalAssignee) {
      if (task.assignees) merged.assignees = task.assignees;
      if (task.assignee) merged.assignee = task.assignee;
      if (task.assignee_id != null) merged.assignee_id = task.assignee_id;
    }

    const due = getTaskDueValue(merged);
    const prio = merged.priority || merged['Priority'] || 'Medium';
    const stat = merged.status || merged['Status'] || 'To Do';

    return {
      ...merged,
      dueDate: due,
      priority: prio,
      status: stat,
    };
  };

  const fullTasks = [];
  const seenIds = new Set();
  const seenKeys = new Set();
  const seenTitles = new Set();

  const registerTask = (t) => {
    if (t.id != null) seenIds.add(String(t.id));
    if (t.serverId != null) seenIds.add(String(t.serverId));
    const tkey = getTaskKeyValue(t);
    if (tkey) seenKeys.add(tkey);
    const ttitle = normalizeTaskTitle(getTaskTitleText(t));
    if (ttitle) seenTitles.add(ttitle);
    fullTasks.push(t);
  };

  rawDbTasks.forEach(t => {
    if (!t) return;
    registerTask(mergeTask(t));
  });

  orderedLocalTasks.forEach(t => {
    if (!t) return;
    const tid = t.id != null ? String(t.id) : '';
    const tkey = getTaskKeyValue(t);
    const ttitle = normalizeTaskTitle(getTaskTitleText(t));
    if ((tid && seenIds.has(tid)) || (tkey && seenKeys.has(tkey)) || (ttitle && seenTitles.has(ttitle))) {
      return;
    }
    registerTask(mergeTask(t));
  });

  const combinedBacklog = dedupeLocal([...localSprintTasks, ...localBoardBacklogTasks]);
  const backlogIds = new Set();
  const backlogKeys = new Set();
  const backlogTitles = new Set();
  combinedBacklog.forEach(t => {
    if (t.id != null) backlogIds.add(String(t.id));
    if (t.serverId != null) backlogIds.add(String(t.serverId));
    const k = getTaskKeyValue(t);
    if (k) backlogKeys.add(k);
    const title = normalizeTaskTitle(getTaskTitleText(t));
    if (title) backlogTitles.add(title);
  });

  return {
    fullTasks,
    backlogIds,
    backlogKeys,
    backlogTitles,
  };
};

const isTaskUnassigned = (task) => {
  if (!task) return true;
  if (Array.isArray(task.assignees) && task.assignees.length > 0) return false;
  if (task.assignee_id != null && String(task.assignee_id).trim() !== '') return false;
  if (task.user_id != null && String(task.user_id).trim() !== '') return false;
  const raw = task.assignee || task['Responsible'] || task['Added by'];
  if (!raw) return true;
  const norm = String(raw).trim().toLowerCase();
  return norm === '' || norm === 'unassigned';
};

const HEALTH_METRICS = [
  {
    id: 'completion',
    label: 'Completion %',
    shortDesc: 'Tasks marked Done / Completed across the project',
    guidance: 'Higher is better',
    goodLow: false,
    icon: CheckCircle2,
    strokeStart: '#2563eb',
    strokeEnd: '#93c5fd',
    glowPrimary: 'rgba(59, 130, 246, 0.9)',
    glowSecondary: 'rgba(96, 165, 250, 0.55)',
    accentHex: '#60a5fa',
  },
  {
    id: 'overdue',
    label: 'Overdue Rate',
    shortDesc: 'Past-due incomplete tasks relative to total project tasks',
    guidance: 'Lower is better',
    goodLow: true,
    icon: Clock,
    strokeStart: '#e11d48',
    strokeEnd: '#fda4af',
    glowPrimary: 'rgba(244, 63, 94, 0.9)',
    glowSecondary: 'rgba(251, 113, 133, 0.5)',
    accentHex: '#fb7185',
  },
  {
    id: 'escalated',
    label: 'Escalated Share',
    shortDesc: 'Share of High / Highest / Critical priority tasks',
    guidance: 'Lower indicates balanced distribution',
    goodLow: true,
    icon: Flame,
    strokeStart: '#d97706',
    strokeEnd: '#fde68a',
    glowPrimary: 'rgba(245, 158, 11, 0.9)',
    glowSecondary: 'rgba(251, 191, 36, 0.5)',
    accentHex: '#fbbf24',
  },
  {
    id: 'backlog',
    label: 'Backlog Share',
    shortDesc: 'Tasks in Backlog List or Backlog Board out of all project tasks',
    guidance: 'Lower shows faster backlog burn-down',
    goodLow: true,
    icon: Layers,
    strokeStart: '#9333ea',
    strokeEnd: '#e9d5ff',
    glowPrimary: 'rgba(168, 85, 247, 0.9)',
    glowSecondary: 'rgba(192, 132, 252, 0.5)',
    accentHex: '#c084fc',
  },
  {
    id: 'unassigned',
    label: 'Unassigned %',
    shortDesc: 'Tasks without an assigned owner in the project',
    guidance: 'Lower indicates clear ownership',
    goodLow: true,
    icon: UserX,
    strokeStart: '#0891b2',
    strokeEnd: '#a5f3fc',
    glowPrimary: 'rgba(6, 182, 212, 0.9)',
    glowSecondary: 'rgba(34, 211, 238, 0.5)',
    accentHex: '#22d3ee',
  },
];

const isHighPriority = (task) => {
  if (task.is_escalated || task.escalated || task.isEscalated) return true;
  const p = task.priority || task['Priority'] || task.Priority || task.priority_level;
  if (!p) return false;
  const norm = String(p).trim().toLowerCase();
  return (
    norm === 'high' ||
    norm === 'highest' ||
    norm === 'urgent' ||
    norm === 'critical' ||
    norm === 'escalated' ||
    norm === 'p1' ||
    norm === 'blocker' ||
    norm.startsWith('high') ||
    norm.includes('urgent') ||
    norm.includes('critical') ||
    norm.includes('escalat')
  );
};

export default function PMDetailsPage({ pm, onBack }) {
  const [projects, setProjects] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingWorkforce, setLoadingWorkforce] = useState(true);
  const [activeTable, setActiveTable] = useState(null); // 'projects' | 'overdue' | 'workforce' | 'health' | 'sprints' | null
  const [selectedHealthProjectId, setSelectedHealthProjectId] = useState(null);
  const [activeHealthMetric, setActiveHealthMetric] = useState('completion');
  const [refreshingHealth, setRefreshingHealth] = useState(false);
  const [healthTick, setHealthTick] = useState(0);

  useEffect(() => {
    let isMounted = true;
    const fetchData = async () => {
      if (!pm?.id) return;
      try {
        setLoading(true);
        setLoadingWorkforce(true);
        const [projRes, workRes] = await Promise.all([
          api.pms.getProjects(pm.id).catch(err => {
            console.error('Failed to fetch PM projects:', err);
            return { projects: [] };
          }),
          api.pms.getWorkforce(pm.id).catch(err => {
            console.error('Failed to fetch PM workforce:', err);
            return { employees: [] };
          })
        ]);
        if (isMounted) {
          const loadedProjects = projRes.projects || [];
          setProjects(loadedProjects);
          setEmployees(workRes.employees || []);
          if (loadedProjects.length > 0) {
            setSelectedHealthProjectId(prev =>
              prev && loadedProjects.some(p => String(p.id) === String(prev))
                ? prev
                : loadedProjects[0].id
            );
          }
        }
      } catch (err) {
        console.error('Failed to fetch PM details data:', err);
      } finally {
        if (isMounted) {
          setLoading(false);
          setLoadingWorkforce(false);
        }
      }
    };

    fetchData();
    return () => {
      isMounted = false;
    };
  }, [pm?.id]);

  // Listen for cross-tab localStorage updates while inspecting project health
  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key && e.key.startsWith('pmpulse_')) {
        setHealthTick(t => t + 1);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const refreshHealthMetrics = useCallback(async () => {
    if (!pm?.id) return;
    try {
      setRefreshingHealth(true);
      const projRes = await api.pms.getProjects(pm.id);
      if (projRes && Array.isArray(projRes.projects)) {
        setProjects(projRes.projects);
      }
      setHealthTick(t => t + 1);
    } catch (err) {
      console.error('Failed to refresh live project health data:', err);
    } finally {
      setRefreshingHealth(false);
    }
  }, [pm?.id]);

  // Reconcile and calculate total active tasks assigned to an employee across all projects (matching WorkforceDirectory mechanism)
  const getEmployeeActiveTaskCount = (emp) => {
    let storageActiveCount = 0;
    try {
      const countedTaskKeys = new Set();

      // Scan all localStorage keys for project listTasks and boardTasks
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;

        let projectId = null;
        let isList = false;
        let isBoard = false;

        if (key.startsWith('pmpulse_listTasks_')) {
          projectId = key.replace('pmpulse_listTasks_', '');
          isList = true;
        } else if (key.startsWith('pmpulse_boardTasks_')) {
          projectId = key.replace('pmpulse_boardTasks_', '');
          isBoard = true;
        }

        if (projectId && (isList || isBoard)) {
          const raw = localStorage.getItem(key);
          if (raw) {
            try {
              const taskList = JSON.parse(raw);
              if (Array.isArray(taskList)) {
                taskList.forEach(task => {
                  if (!task) return;

                  // 1. Check if assigned to this employee
                  let isAssigned = false;
                  if (task.assignee_id && emp.id && String(task.assignee_id) === String(emp.id)) {
                    isAssigned = true;
                  } else if (task.user_id && emp.id && String(task.user_id) === String(emp.id)) {
                    isAssigned = true;
                  } else if (task.assignee && emp.id && String(task.assignee) === String(emp.id)) {
                    isAssigned = true;
                  } else {
                    const empName = (emp.full_name || emp.name || '').trim().toLowerCase();
                    const rawAssignee = typeof task.assignee === 'string' ? task.assignee.trim().toLowerCase() : '';
                    const rawResp = typeof task.Responsible === 'string' ? task.Responsible.trim().toLowerCase() : '';
                    const rawAssignedTo = typeof task.assigned_to === 'string' ? task.assigned_to.trim().toLowerCase() : '';

                    if (empName && (rawAssignee === empName || rawAssignee.replace(/\s+/g, ' ') === empName.replace(/\s+/g, ' ') ||
                                    rawResp === empName || rawResp.replace(/\s+/g, ' ') === empName.replace(/\s+/g, ' ') ||
                                    rawAssignedTo === empName || rawAssignedTo.replace(/\s+/g, ' ') === empName.replace(/\s+/g, ' '))) {
                      isAssigned = true;
                    } else {
                      const empEmail = (emp.email || '').trim().toLowerCase();
                      const rawEmail = typeof task.email === 'string' ? task.email.trim().toLowerCase() : '';
                      if (empEmail && (rawEmail === empEmail || rawAssignee === empEmail || rawResp === empEmail)) {
                        isAssigned = true;
                      }
                    }
                  }

                  if (!isAssigned) return;

                  // 2. Check if task is active (not done/completed/archived/closed)
                  const status = String(task.status || task['Status'] || '').trim().toLowerCase();
                  const isCompleted = ['done', 'completed', 'archived', 'closed', 'remove'].includes(status);
                  if (isCompleted) return;

                  // 3. Deduplicate across list and board views of the same project
                  const taskKey = task.key || task.task_key || task.id ||
                    (task.task || task.title || task.description || task.taskName || task['Issue / Task / Enhancement'] || '').trim().toLowerCase();
                  const uniqueKey = `${projectId}_${taskKey}`;

                  if (!countedTaskKeys.has(uniqueKey)) {
                    countedTaskKeys.add(uniqueKey);
                    storageActiveCount++;
                  }
                });
              }
            } catch (err) {
              console.error(`Error parsing task data for ${key}:`, err);
            }
          }
        }
      }
    } catch (err) {
      console.error('Error computing local employee active tasks:', err);
    }

    const dbCount = Number(emp.active_task_count) || 0;
    return Math.max(dbCount, storageActiveCount);
  };

  /* ── Overdue & Health Calculations per Project (canonical DB + localStorage reconciliation) ── */
  const projectAnalyticsData = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return projects.map(proj => {
      const { fullTasks, backlogIds, backlogKeys, backlogTitles } = buildCanonicalProjectTasks(proj);
      const total = fullTasks.length;

      let totalOverdue = 0;
      let highPriorityOverdue = 0;
      let completedCount = 0;
      let escalatedCount = 0;
      let backlogCount = 0;
      let unassignedCount = 0;

      fullTasks.forEach(t => {
        const statNorm = String(t.status || t['Status'] || 'To Do').trim().toLowerCase();

        // 1. Completion %
        if (COMPLETION_LOWER_SET.has(statNorm)) {
          completedCount += 1;
        }

        // 2. Overdue Rate
        const due = getTaskDueValue(t);
        const d = parseDate(due);
        if (d) {
          d.setHours(0, 0, 0, 0);
          if (d < today && !DONE_LOWER_SET.has(statNorm)) {
            totalOverdue += 1;
            if (isHighPriority(t)) {
              highPriorityOverdue += 1;
            }
          }
        }

        // 3. Escalated Share (High / Highest / Critical / Urgent priority)
        if (isHighPriority(t)) {
          escalatedCount += 1;
        }

        // 4. Backlog Share (Tasks in Backlog List / Backlog Board views or explicitly Backlog status)
        const tid = t.id != null ? String(t.id) : '';
        const tsid = t.serverId != null ? String(t.serverId) : '';
        const tkey = getTaskKeyValue(t);
        const ttitle = normalizeTaskTitle(getTaskTitleText(t));
        const inBacklog =
          statNorm === 'backlog' ||
          (tid && backlogIds.has(tid)) ||
          (tsid && backlogIds.has(tsid)) ||
          (tkey && backlogKeys.has(tkey)) ||
          (ttitle && backlogTitles.has(ttitle));
        if (inBacklog) {
          backlogCount += 1;
        }

        // 5. Unassigned %
        if (isTaskUnassigned(t)) {
          unassignedCount += 1;
        }
      });

      const toPct = (count) => (total > 0 ? Math.round((count / total) * 1000) / 10 : 0);

      return {
        id: proj.id,
        name: proj.title || proj.name || 'Untitled Project',
        totalTasks: total,
        totalOverdueTasks: totalOverdue,
        highPriorityOverdueTasks: highPriorityOverdue,
        metrics: {
          completion: { pct: toPct(completedCount), count: completedCount, total },
          overdue: { pct: toPct(totalOverdue), count: totalOverdue, total },
          escalated: { pct: toPct(escalatedCount), count: escalatedCount, total },
          backlog: { pct: toPct(backlogCount), count: backlogCount, total },
          unassigned: { pct: toPct(unassignedCount), count: unassignedCount, total },
        },
      };
    });
  }, [projects, healthTick]);

  const projectOverdueData = projectAnalyticsData;

  const projectHealthMap = useMemo(() => {
    const map = new Map();
    projectAnalyticsData.forEach(item => map.set(String(item.id), item));
    return map;
  }, [projectAnalyticsData]);

  const overallCompletionPct = useMemo(() => {
    let totalTasksAll = 0;
    let totalCompletedAll = 0;
    projectAnalyticsData.forEach(item => {
      totalTasksAll += item.totalTasks;
      totalCompletedAll += item.metrics.completion.count;
    });
    if (totalTasksAll === 0) return 0;
    return Math.round((totalCompletedAll / totalTasksAll) * 1000) / 10;
  }, [projectAnalyticsData]);

  const totalOverdueCount = useMemo(() => {
    return projectOverdueData.reduce((sum, item) => sum + item.totalOverdueTasks, 0);
  }, [projectOverdueData]);

  /* ── Active Sprint Tracking Telemetry per Project (DB sprint_config + active tasks) ── */
  const projectSprintTrackingData = useMemo(() => {
    const mapped = projects.map((proj) => {
      const { fullTasks } = buildCanonicalProjectTasks(proj);
      const localSprintCfg = getSafeStorage(`pmpulse_sprintConfig_${proj.id}`, null);
      const effectiveSprintConfig = proj.sprintConfig || localSprintCfg || null;

      const fullById = new Map();
      const fullByKey = new Map();
      const fullByTitle = new Map();
      fullTasks.forEach((ft) => {
        if (ft.id != null) fullById.set(String(ft.id), ft);
        if (ft.serverId != null) fullById.set(String(ft.serverId), ft);
        const k = getTaskKeyValue(ft);
        if (k) fullByKey.set(k, ft);
        const nt = normalizeTaskTitle(getTaskTitleText(ft));
        if (nt) fullByTitle.set(nt, ft);
      });

      let activeSprintTasks = [];
      if (!effectiveSprintConfig?.isCompleted) {
        const dbActiveTasks = fullTasks.filter((t) => String(t.sprint_scope || '').toLowerCase() === 'active');
        const localList = getSafeStorage(`pmpulse_listTasks_${proj.id}`, []);
        const localBoard = getSafeStorage(`pmpulse_boardTasks_${proj.id}`, []);
        const reconciledLocal = (Array.isArray(localList) || Array.isArray(localBoard))
          ? [...(Array.isArray(localList) ? localList : []), ...(Array.isArray(localBoard) ? localBoard : [])].map((lt) => {
              if (!lt) return null;
              const matched =
                (lt.id != null ? fullById.get(String(lt.id)) : null) ||
                (getTaskKeyValue(lt) ? fullByKey.get(getTaskKeyValue(lt)) : null) ||
                (normalizeTaskTitle(getTaskTitleText(lt)) ? fullByTitle.get(normalizeTaskTitle(getTaskTitleText(lt))) : null);
              return matched ? { ...lt, ...matched, status: matched.status || lt.status || 'To Do' } : lt;
            }).filter(Boolean)
          : [];

        activeSprintTasks = [...dbActiveTasks, ...reconciledLocal];
      }

      const sprintMetrics = computeSprintMetrics(effectiveSprintConfig, activeSprintTasks);
      return {
        id: proj.id,
        name: proj.title || proj.name || 'Untitled Project',
        status: proj.status || 'active',
        priority: proj.priority || 'Medium',
        sprintMetrics,
      };
    });

    const rank = { overdue: 0, behind: 1, watch: 2, on_track: 3, ahead: 4, empty: 5, scheduled: 6, completed: 7, unconfigured: 8 };
    return [...mapped].sort((a, b) => (rank[a.sprintMetrics.healthStatus] ?? 9) - (rank[b.sprintMetrics.healthStatus] ?? 9));
  }, [projects, healthTick]);

  const sprintSummary = useMemo(() => {
    let activeCount = 0;
    let behindCount = 0;
    let onTrackCount = 0;
    let completedCount = 0;

    projectSprintTrackingData.forEach(({ sprintMetrics }) => {
      if (sprintMetrics.hasConfig && !sprintMetrics.isCompleted) {
        activeCount += 1;
        if (sprintMetrics.isBehindSchedule || sprintMetrics.healthStatus === 'watch') {
          behindCount += 1;
        } else if (sprintMetrics.healthStatus === 'on_track' || sprintMetrics.healthStatus === 'ahead') {
          onTrackCount += 1;
        }
      } else if (sprintMetrics.isCompleted) {
        completedCount += 1;
      }
    });

    return { activeCount, behindCount, onTrackCount, completedCount };
  }, [projectSprintTrackingData]);

  const selectedHealthProject = useMemo(() => {
    if (projects.length === 0) return null;
    return projects.find(p => String(p.id) === String(selectedHealthProjectId)) || projects[0];
  }, [projects, selectedHealthProjectId]);

  const selectedProjectHealth = useMemo(() => {
    if (!selectedHealthProject) return null;
    return projectHealthMap.get(String(selectedHealthProject.id)) || null;
  }, [selectedHealthProject, projectHealthMap]);

  const activeMetricConfig = useMemo(() => {
    return HEALTH_METRICS.find(m => m.id === activeHealthMetric) || HEALTH_METRICS[0];
  }, [activeHealthMetric]);

  const activeMetricStats = selectedProjectHealth?.metrics?.[activeMetricConfig.id] || {
    pct: 0,
    count: 0,
    total: 0,
  };

  if (!pm) return null;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header bar matching Superuser Administration Hub */}
      <div
        className="jira-card p-5 flex flex-wrap items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="btn-secondary py-2 px-3 text-xs font-semibold flex items-center gap-2 hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer"
            title="Return to Superuser Administration Hub"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Hub</span>
          </button>
          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700/60 hidden sm:block" />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                {pm.full_name}
              </h1>
              <span className={`lozenge ${pm.status === 'inactive' ? 'bg-slate-100 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600' : 'lozenge-success'}`}>
                {pm.status === 'inactive' ? 'Inactive' : 'Active'}
              </span>
            </div>
            <p className="text-xs mt-0.5 text-slate-600 dark:text-slate-400">
              Project Manager Details
            </p>
          </div>
        </div>
      </div>

      {/* ── KPIs Section (under the Project manager_name div) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
        {/* 1. Total Projects KPI */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveTable(prev => prev === 'projects' ? null : 'projects')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTable(prev => prev === 'projects' ? null : 'projects');
            }
          }}
          className={`jira-card p-5 cursor-pointer transition-all duration-200 select-none group ${
            activeTable === 'projects'
              ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-lg'
              : 'hover:border-[var(--accent-gold)]'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeTable === 'projects' ? 'Click to hide projects table' : 'Click to view all projects'}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-1">
                Total Projects
              </p>
              <div className="flex items-baseline gap-2">
                <h3 className="text-3xl font-bold text-blue-600 dark:text-blue-500">
                  {loading ? (
                    <Loader2 className="w-7 h-7 animate-spin inline text-blue-600 dark:text-blue-500" />
                  ) : (
                    projects.length
                  )}
                </h3>
              </div>
              <p className="text-[11px] mt-2 flex items-center gap-1 font-medium text-[var(--accent-gold)]">
                {activeTable === 'projects' ? (
                  <>
                    <span>Hide projects table</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Click to view project details</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-blue-500/10 rounded-lg text-blue-600 dark:text-blue-500 group-hover:bg-blue-500/20 transition-colors">
              <FolderGit2 className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 2. OverDued Task KPI (in succession to Total Projects KPI) */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveTable(prev => prev === 'overdue' ? null : 'overdue')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTable(prev => prev === 'overdue' ? null : 'overdue');
            }
          }}
          className={`jira-card p-5 cursor-pointer transition-all duration-200 select-none group ${
            activeTable === 'overdue'
              ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-lg'
              : 'hover:border-[var(--accent-gold)]'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeTable === 'overdue' ? 'Click to hide overdue breakdown' : 'Click to view overdue breakdown by project'}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-1">
                OverDued Task
              </p>
              <div className="flex items-baseline gap-2">
                <h3 className="text-3xl font-bold text-red-600 dark:text-red-500">
                  {loading ? (
                    <Loader2 className="w-7 h-7 animate-spin inline text-red-600 dark:text-red-500" />
                  ) : (
                    totalOverdueCount
                  )}
                </h3>
              </div>
              <p className="text-[11px] mt-2 flex items-center gap-1 font-medium text-[var(--accent-gold)]">
                {activeTable === 'overdue' ? (
                  <>
                    <span>Hide overdue table</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Click to view overdue breakdown</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-red-500/10 rounded-lg text-red-600 dark:text-red-500 group-hover:bg-red-500/20 transition-colors">
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 3. Total Workforce KPI (in succession to OverDued KPI) */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setActiveTable(prev => prev === 'workforce' ? null : 'workforce')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTable(prev => prev === 'workforce' ? null : 'workforce');
            }
          }}
          className={`jira-card p-5 cursor-pointer transition-all duration-200 select-none group ${
            activeTable === 'workforce'
              ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-lg'
              : 'hover:border-[var(--accent-gold)]'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeTable === 'workforce' ? 'Click to hide workforce table' : 'Click to view workforce directory'}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-1">
                Total Workforce
              </p>
              <div className="flex items-baseline gap-2">
                <h3 className="text-3xl font-bold text-purple-600 dark:text-purple-400">
                  {loadingWorkforce ? (
                    <Loader2 className="w-7 h-7 animate-spin inline text-purple-600 dark:text-purple-400" />
                  ) : (
                    employees.length
                  )}
                </h3>
              </div>
              <p className="text-[11px] mt-2 flex items-center gap-1 font-medium text-[var(--accent-gold)]">
                {activeTable === 'workforce' ? (
                  <>
                    <span>Hide workforce table</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Click to view workforce directory</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-purple-500/10 rounded-lg text-purple-600 dark:text-purple-400 group-hover:bg-purple-500/20 transition-colors">
              <Users className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 4. Project Health Index KPI (in succession to Total Workforce KPI) */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const nextOpen = activeTable !== 'health';
            setActiveTable(nextOpen ? 'health' : null);
            if (nextOpen) {
              if (!selectedHealthProjectId && projects.length > 0) {
                setSelectedHealthProjectId(projects[0].id);
              }
              refreshHealthMetrics();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const nextOpen = activeTable !== 'health';
              setActiveTable(nextOpen ? 'health' : null);
              if (nextOpen) {
                if (!selectedHealthProjectId && projects.length > 0) {
                  setSelectedHealthProjectId(projects[0].id);
                }
                refreshHealthMetrics();
              }
            }
          }}
          className={`jira-card p-5 cursor-pointer transition-all duration-200 select-none group ${
            activeTable === 'health'
              ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-lg'
              : 'hover:border-[var(--accent-gold)]'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeTable === 'health' ? 'Click to hide Project Health Index' : 'Click to inspect Project Health Index'}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-1">
                Project Health Index
              </p>
              <div className="flex items-baseline gap-2">
                <h3 className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                  {loading ? (
                    <Loader2 className="w-7 h-7 animate-spin inline text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    `${overallCompletionPct}%`
                  )}
                </h3>
              </div>
              <p className="text-[11px] mt-2 flex items-center gap-1 font-medium text-[var(--accent-gold)]">
                {activeTable === 'health' ? (
                  <>
                    <span>Hide health index</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Click to inspect project health</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-emerald-500/10 rounded-lg text-emerald-600 dark:text-emerald-400 group-hover:bg-emerald-500/20 transition-colors">
              <Activity className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* 5. Active Sprint Tracking KPI */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const nextOpen = activeTable !== 'sprints';
            setActiveTable(nextOpen ? 'sprints' : null);
            if (nextOpen) {
              refreshHealthMetrics();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const nextOpen = activeTable !== 'sprints';
              setActiveTable(nextOpen ? 'sprints' : null);
              if (nextOpen) {
                refreshHealthMetrics();
              }
            }
          }}
          className={`jira-card p-5 cursor-pointer transition-all duration-200 select-none group ${
            activeTable === 'sprints'
              ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-lg'
              : 'hover:border-[var(--accent-gold)]'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeTable === 'sprints' ? 'Click to hide Active Sprint Tracking' : 'Click to inspect Active Sprint Tracking across projects'}
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-600 dark:text-slate-400 text-sm font-medium mb-1">
                Active Sprint Tracking
              </p>
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="text-3xl font-bold text-indigo-600 dark:text-indigo-400">
                  {loading ? (
                    <Loader2 className="w-7 h-7 animate-spin inline text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    sprintSummary.activeCount
                  )}
                </h3>
                {!loading && sprintSummary.behindCount > 0 && (
                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                    {sprintSummary.behindCount} at risk
                  </span>
                )}
              </div>
              <p className="text-[11px] mt-2 flex items-center gap-1 font-medium text-[var(--accent-gold)]">
                {activeTable === 'sprints' ? (
                  <>
                    <span>Hide sprint tracking</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <span>Click to track sprints</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-indigo-500/10 rounded-lg text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-500/20 transition-colors">
              <Flame className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      {/* ── Project Health Index Two-Section Panel ── */}
      {activeTable === 'health' && (
        <div
          className="jira-card p-5 space-y-5 animate-fade-up"
          style={{ background: 'var(--color-surface-solid)' }}
        >
          {/* Section Header */}
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-700/50 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                  Project Health Index &bull; {pm.full_name}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Select a project on the left and click any health parameter below for live metrics
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={refreshHealthMetrics}
              disabled={refreshingHealth}
              className="btn-secondary py-1.5 px-3 text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-60"
              title="Recalculate live metrics from server"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingHealth ? 'animate-spin' : ''}`} />
              <span>{refreshingHealth ? 'Refreshing...' : 'Refresh Live Metrics'}</span>
            </button>
          </div>

          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="w-7 h-7 animate-spin mb-2 text-[var(--accent-gold)]" />
              <span className="text-sm font-medium">Loading projects and computing health metrics...</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No projects found under {pm.full_name}. Create or assign a project to view its health index.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left Div: Sleek List of Projects under the PM */}
              <div
                className="lg:col-span-5 rounded-xl border p-4 flex flex-col"
                style={{
                  background: 'var(--color-neutral-bg)',
                  borderColor: 'var(--color-border)',
                }}
              >
                <div className="flex items-center justify-between mb-3 px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Managed Projects ({projects.length})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Click to inspect
                  </span>
                </div>

                <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                  {projects.map((proj) => {
                    const isSelected = String(proj.id) === String(selectedHealthProject?.id);
                    const analytics = projectHealthMap.get(String(proj.id));
                    const totalTasks = analytics?.totalTasks ?? proj.task_count ?? 0;
                    const completionPct = analytics?.metrics?.completion?.pct ?? 0;

                    return (
                      <button
                        key={proj.id}
                        type="button"
                        onClick={() => {
                          setSelectedHealthProjectId(proj.id);
                          refreshHealthMetrics();
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all duration-200 cursor-pointer group ${
                          isSelected
                            ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-md'
                            : 'hover:border-[var(--accent-gold)]/60'
                        }`}
                        style={{
                          background: isSelected
                            ? 'var(--accent-gold-dim)'
                            : 'var(--color-surface-solid)',
                          borderColor: isSelected ? 'var(--accent-gold)' : 'var(--color-border)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0 transition-transform duration-200"
                                style={{
                                  background: isSelected ? 'var(--accent-gold)' : 'var(--color-text-3)',
                                  boxShadow: isSelected ? '0 0 8px var(--accent-gold)' : 'none',
                                  transform: isSelected ? 'scale(1.15)' : 'scale(1)',
                                }}
                              />
                              <h3
                                className="text-sm font-bold truncate"
                                style={{ color: isSelected ? 'var(--accent-gold)' : 'var(--color-text-1)' }}
                              >
                                {proj.title || proj.name || 'Untitled Project'}
                              </h3>
                            </div>
                            <div className="flex items-center flex-wrap gap-2 mt-2 pl-4">
                              <StatusBadge status={proj.status} />
                              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {totalTasks} {totalTasks === 1 ? 'task' : 'tasks'}
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className="text-xs font-mono font-bold px-2 py-0.5 rounded-md"
                              style={{
                                background: isSelected ? 'rgba(245, 158, 11, 0.18)' : 'var(--lozenge-default-bg)',
                                color: isSelected ? 'var(--accent-gold)' : 'var(--color-text-2)',
                              }}
                            >
                              {completionPct}%
                            </span>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                              done
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Div: Neon Circular Progress Ring & 5 Parameter Buttons */}
              <div
                className="lg:col-span-7 rounded-xl border p-6 flex flex-col items-center justify-between gap-6"
                style={{
                  background: 'var(--color-neutral-bg)',
                  borderColor: 'var(--color-border)',
                }}
              >
                {/* Selected Project & Active Metric Title */}
                <div className="w-full flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider font-bold text-slate-500 dark:text-slate-400">
                      Active Project Health Gauge
                    </p>
                    <h3 className="text-base font-bold mt-0.5" style={{ color: 'var(--color-text-1)' }}>
                      {selectedHealthProject?.title || selectedHealthProject?.name || 'Select a Project'}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full border"
                      style={{
                        color: activeMetricConfig.accentHex,
                        borderColor: `${activeMetricConfig.accentHex}55`,
                        background: `${activeMetricConfig.accentHex}18`,
                      }}
                    >
                      {activeMetricConfig.guidance}
                    </span>
                  </div>
                </div>

                {/* Neon Circular Progress Bar */}
                {(() => {
                  const size = 224;
                  const strokeWidth = 24;
                  const center = size / 2;
                  const radius = center - strokeWidth / 2 - 8; // leaves room for outer neon glow
                  const circumference = 2 * Math.PI * radius;
                  const clampedPct = Math.max(0, Math.min(100, Number(activeMetricStats.pct) || 0));
                  const dashOffset = circumference * (1 - clampedPct / 100);
                  const gradId = `health-neon-grad-${activeMetricConfig.id}`;
                  const displayPct = Number.isInteger(clampedPct) ? `${clampedPct}%` : `${clampedPct.toFixed(1)}%`;

                  return (
                    <div className="flex flex-col items-center gap-3">
                      <div
                        className="relative flex items-center justify-center"
                        style={{ width: size, height: size }}
                      >
                        <svg
                          width={size}
                          height={size}
                          viewBox={`0 0 ${size} ${size}`}
                          className="overflow-visible"
                          style={{ transform: 'rotate(-90deg)' }}
                          aria-label={`${activeMetricConfig.label}: ${displayPct}`}
                        >
                          <defs>
                            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor={activeMetricConfig.strokeEnd} />
                              <stop offset="55%" stopColor={activeMetricConfig.strokeStart} />
                              <stop offset="100%" stopColor={activeMetricConfig.strokeEnd} />
                            </linearGradient>
                          </defs>

                          {/* Recessed Track Circle */}
                          <circle
                            cx={center}
                            cy={center}
                            r={radius}
                            fill="none"
                            className="stroke-slate-300/60 dark:stroke-slate-700/65"
                            strokeWidth={strokeWidth}
                          />

                          {/* Neon Glowing Progress Arc */}
                          <circle
                            cx={center}
                            cy={center}
                            r={radius}
                            fill="none"
                            stroke={`url(#${gradId})`}
                            strokeWidth={strokeWidth}
                            strokeDasharray={circumference}
                            strokeDashoffset={dashOffset}
                            strokeLinecap="butt"
                            style={{
                              transition: 'stroke-dashoffset 0.7s cubic-bezier(0.22, 1, 0.36, 1)',
                              filter: clampedPct > 0
                                ? `drop-shadow(0 0 8px ${activeMetricConfig.glowPrimary}) drop-shadow(0 0 18px ${activeMetricConfig.glowSecondary})`
                                : 'none',
                            }}
                          />
                        </svg>

                        {/* Inner Elevated Disc (matching reference image centerpiece) */}
                        <div
                          className="absolute rounded-full flex flex-col items-center justify-center select-none border border-slate-300/70 dark:border-white/15 bg-white dark:bg-[#2a313c]"
                          style={{
                            width: radius * 2 - strokeWidth + 2,
                            height: radius * 2 - strokeWidth + 2,
                            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.38), inset 0 1px 2px rgba(255, 255, 255, 0.14)',
                          }}
                        >
                          {refreshingHealth ? (
                            <Loader2
                              className="w-7 h-7 animate-spin"
                              style={{ color: activeMetricConfig.accentHex }}
                            />
                          ) : (
                            <span
                              className="text-4xl font-extrabold tracking-tight tabular-nums"
                              style={{
                                color: 'var(--color-text-1)',
                                textShadow: `0 0 18px ${activeMetricConfig.glowSecondary}`,
                              }}
                            >
                              {displayPct}
                            </span>
                          )}
                          <span className="text-[11px] font-semibold mt-1 text-slate-500 dark:text-slate-300">
                            {activeMetricConfig.label}
                          </span>
                        </div>
                      </div>

                      {/* Exact Task Count Readout */}
                      <div className="text-center">
                        <p className="text-xs font-mono font-semibold" style={{ color: 'var(--color-text-2)' }}>
                          {activeMetricStats.count} / {activeMetricStats.total} tasks
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {activeMetricConfig.shortDesc}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* 5 Parameter Buttons Below the Circular Progress Bar */}
                <div className="w-full pt-2 border-t border-slate-200 dark:border-slate-700/50">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                    {HEALTH_METRICS.map((metric) => {
                      const MetricIcon = metric.icon;
                      const isActive = activeHealthMetric === metric.id;
                      const metricStat = selectedProjectHealth?.metrics?.[metric.id];
                      const previewPct = metricStat ? (Number.isInteger(metricStat.pct) ? `${metricStat.pct}%` : `${metricStat.pct.toFixed(1)}%`) : '0%';

                      return (
                        <button
                          key={metric.id}
                          type="button"
                          onClick={() => {
                            setActiveHealthMetric(metric.id);
                            refreshHealthMetrics();
                          }}
                          className="flex flex-col items-center justify-center gap-1 px-2.5 py-2.5 rounded-xl border text-center transition-all duration-200 cursor-pointer"
                          style={{
                            background: isActive ? `${metric.accentHex}1c` : 'var(--color-surface-solid)',
                            borderColor: isActive ? metric.accentHex : 'var(--color-border)',
                            boxShadow: isActive ? `0 0 14px ${metric.glowSecondary}` : 'none',
                          }}
                          title={metric.shortDesc}
                        >
                          <div className="flex items-center gap-1.5">
                            <MetricIcon
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: isActive ? metric.accentHex : 'var(--color-text-3)' }}
                            />
                            <span
                              className="text-[11px] font-bold leading-tight"
                              style={{ color: isActive ? 'var(--color-text-1)' : 'var(--color-text-2)' }}
                            >
                              {metric.label}
                            </span>
                          </div>
                          <span
                            className="text-xs font-mono font-bold tabular-nums"
                            style={{ color: isActive ? metric.accentHex : 'var(--color-text-3)' }}
                          >
                            {previewPct}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Table 1: Projects Table (Appears when clicking Total Projects KPI) ── */}
      {activeTable === 'projects' && (
        <div className="jira-card p-5 space-y-4 animate-fade-up" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-700/50 pb-3">
            <div className="flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-blue-500" />
              <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                Projects under {pm.full_name} ({projects.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {projects.filter(p => (p.status || '').toLowerCase() === 'active').length} Active &bull;{' '}
              {projects.filter(p => (p.status || '').toLowerCase() !== 'active').length} Inactive / Complete
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Members</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Total Tasks</th>
                  <th className="px-4 py-3">Start Date</th>
                  <th className="px-4 py-3">End Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[var(--accent-gold)]" />
                      <span>Loading projects...</span>
                    </td>
                  </tr>
                ) : projects.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      No projects found under this Project Manager.
                    </td>
                  </tr>
                ) : (
                  projects.map((proj) => (
                    <tr
                      key={proj.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {/* Name */}
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        <div>
                          <span>{proj.title || proj.name || 'Untitled Project'}</span>
                          {proj.description && (
                            <p className="text-xs font-normal text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5 max-w-xs">
                              {proj.description}
                            </p>
                          )}
                        </div>
                      </td>

                      {/* Category */}
                      <td className="px-4 py-3">
                        <CategoryBadge category={proj.category} />
                      </td>

                      {/* Status (active/complete) */}
                      <td className="px-4 py-3">
                        <StatusBadge status={proj.status} />
                      </td>

                      {/* Members */}
                      <td className="px-4 py-3">
                        <span className="text-xs font-semibold flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                          <Users className="w-3.5 h-3.5" />
                          <span>{proj.member_count ?? 0}</span>
                        </span>
                      </td>

                      {/* Priority */}
                      <td className="px-4 py-3">
                        <PriorityBadge priority={proj.priority} />
                      </td>

                      {/* Total Tasks */}
                      <td className="px-4 py-3">
                        <span className="lozenge lozenge-default font-mono">
                          {proj.task_count ?? 0} Tasks
                        </span>
                      </td>

                      {/* Start Date */}
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {proj.start_date || '—'}
                      </td>

                      {/* End Date */}
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {proj.end_date || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Table 2: Overdue Tasks Breakdown Table (Appears when clicking OverDued Task KPI) ── */}
      {activeTable === 'overdue' && (
        <div className="jira-card p-5 space-y-4 animate-fade-up" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-700/50 pb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-red-500" />
              <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                Overdue Tasks Breakdown &bull; {pm.full_name}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="lozenge bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                {totalOverdueCount} Total Overdue
              </span>
              <span className="text-slate-500 dark:text-slate-400">across {projects.length} {projects.length === 1 ? 'project' : 'projects'}</span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-3">Project Name</th>
                  <th className="px-4 py-3">Total Overdue Tasks</th>
                  <th className="px-4 py-3">High Priority Tasks from Overdues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {loading ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-red-500" />
                      <span>Calculating overdue tasks...</span>
                    </td>
                  </tr>
                ) : projectOverdueData.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      No projects found under this Project Manager.
                    </td>
                  </tr>
                ) : (
                  projectOverdueData.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {/* Project Name */}
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        <span>{item.name}</span>
                      </td>

                      {/* Total Overdue Tasks */}
                      <td className="px-4 py-3">
                        {item.totalOverdueTasks > 0 ? (
                          <span className="lozenge bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 font-mono font-bold">
                            {item.totalOverdueTasks} {item.totalOverdueTasks === 1 ? 'Task' : 'Tasks'}
                          </span>
                        ) : (
                          <span className="lozenge lozenge-default font-mono">
                            0 Tasks
                          </span>
                        )}
                      </td>

                      {/* High Priority Tasks from Overdues */}
                      <td className="px-4 py-3">
                        {item.highPriorityOverdueTasks > 0 ? (
                          <span className="lozenge font-semibold flex items-center gap-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                            <span>⚡</span>
                            <span>{item.highPriorityOverdueTasks} {item.highPriorityOverdueTasks === 1 ? 'Task' : 'Tasks'}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            0
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Table 2.5: Active Sprint Tracking Panel (Appears when clicking Active Sprint Tracking KPI) ── */}
      {activeTable === 'sprints' && (
        <div className="jira-card p-5 space-y-4 animate-fade-up" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-700/50 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-500">
                <Flame className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                  Active Sprint Tracking — Time Elapsed vs. Task Completion
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Real-time countdown &amp; dual-bar pacing comparison across all projects managed by {pm.full_name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={refreshHealthMetrics}
                disabled={refreshingHealth}
                className="btn-secondary py-1.5 px-2.5 text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-60"
                title="Fetch latest live task & sprint data from server"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingHealth ? 'animate-spin' : ''}`} />
                <span>Refresh Live Data</span>
              </button>
              <span className="lozenge bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 font-semibold">
                {sprintSummary.activeCount} Active
              </span>
              {sprintSummary.behindCount > 0 && (
                <span className="lozenge bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-semibold">
                  {sprintSummary.behindCount} Behind / Watch
                </span>
              )}
              <span className="lozenge bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-semibold">
                {sprintSummary.onTrackCount} On Pace
              </span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Sprint Window</th>
                  <th className="px-4 py-3">Countdown</th>
                  <th className="px-4 py-3 min-w-[260px]">Time Elapsed vs. Completion</th>
                  <th className="px-4 py-3">Schedule Pacing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                      <span>Loading active sprint telemetry...</span>
                    </td>
                  </tr>
                ) : projectSprintTrackingData.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      No projects found under this Project Manager.
                    </td>
                  </tr>
                ) : (
                  projectSprintTrackingData.map(({ id, name, status, priority, sprintMetrics: m }) => {
                    const paceBadgeCls =
                      m.healthStatus === 'overdue' || m.healthStatus === 'behind'
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/35'
                        : m.healthStatus === 'watch'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/35'
                        : m.healthStatus === 'on_track' || m.healthStatus === 'ahead'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                        : m.healthStatus === 'completed'
                        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                        : 'bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600';

                    const completionBarCls =
                      m.isBehindSchedule
                        ? 'bg-rose-500'
                        : m.healthStatus === 'watch'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500';

                    return (
                      <tr key={id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                            <FolderGit2 className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                            <span>{name}</span>
                          </div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <StatusBadge status={status} />
                            <PriorityBadge priority={priority} />
                          </div>
                        </td>

                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                          {m.hasValidDates ? (
                            <div className="space-y-0.5">
                              <div className="font-medium flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{m.startLabel} — {m.endLabel}</span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {m.totalDays}d Sprint (Day {m.elapsedDays}/{m.totalDays})
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">Not Configured</span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-semibold border ${
                              m.isOverdue
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
                                : m.hasValidDates && !m.isCompleted && m.daysRemaining <= 2
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>{m.countdownLabel}</span>
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          {m.hasValidDates ? (
                            <div className="space-y-2">
                              <div>
                                <div className="flex justify-between text-[11px] mb-1">
                                  <span className="text-slate-600 dark:text-slate-400 font-medium">Time Elapsed</span>
                                  <span className="font-mono font-bold text-sky-600 dark:text-sky-400">
                                    {m.timeElapsedPct.toFixed(1)}% ({m.elapsedDays}/{m.totalDays}d)
                                  </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700/70 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-sky-500 transition-all duration-300"
                                    style={{ width: `${m.timeElapsedPct}%` }}
                                  />
                                </div>
                              </div>
                              <div>
                                <div className="flex justify-between text-[11px] mb-1">
                                  <span className="text-slate-600 dark:text-slate-400 font-medium">Tasks Completed</span>
                                  <span className={`font-mono font-bold ${m.isBehindSchedule ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                    {m.taskCompletionPct.toFixed(1)}% ({m.completedTasks}/{m.totalTasks})
                                  </span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700/70 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${completionBarCls}`}
                                    style={{ width: `${m.taskCompletionPct}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {m.totalTasks > 0
                                ? `${m.completedTasks}/${m.totalTasks} tasks Done (no active sprint window)`
                                : 'No sprint window active'}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <span className={`lozenge font-semibold inline-flex items-center gap-1.5 ${paceBadgeCls}`}>
                            {m.isBehindSchedule && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                            <span>
                              {m.healthLabel}
                              {m.hasValidDates && !m.isCompleted && m.totalTasks > 0 && (m.isBehindSchedule || m.healthStatus === 'watch')
                                ? ` (-${m.lagPct.toFixed(1)}%)`
                                : m.hasValidDates && !m.isCompleted && m.totalTasks > 0 && m.scheduleDelta >= 5
                                ? ` (+${m.scheduleDelta.toFixed(1)}%)`
                                : ''}
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Table 3: Workforce Directory Table (Appears when clicking Total Workforce KPI) ── */}
      {activeTable === 'workforce' && (
        <div className="jira-card p-5 space-y-4 animate-fade-up" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-700/50 pb-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              <h2 className="text-sm font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                Workforce Directory &bull; {pm.full_name} ({employees.length})
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="lozenge bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30">
                {employees.length} Total Headcount
              </span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <th className="px-4 py-3">Names (of members)</th>
                  <th className="px-4 py-3">Deparmental Job Role</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Work Email</th>
                  <th className="px-4 py-3">Active Tasks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {loadingWorkforce ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-purple-600 dark:text-purple-400" />
                      <span>Loading workforce directory...</span>
                    </td>
                  </tr>
                ) : employees.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                      No contributors found in the workforce directory under this Project Manager.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => {
                    const activeTasks = getEmployeeActiveTaskCount(emp);
                    const category = emp.employment_type && emp.employment_type.toLowerCase().includes('intern')
                      ? 'Intern'
                      : 'Full Time Contributor';

                    return (
                      <tr
                        key={emp.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        {/* Names (of members) */}
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs uppercase shrink-0 overflow-hidden"
                              style={{
                                background: 'rgba(99, 102, 241, 0.2)',
                                color: '#818cf8',
                                border: '1px solid rgba(99, 102, 241, 0.4)'
                              }}
                            >
                              {emp.avatar_url ? (
                                <img src={emp.avatar_url} alt={emp.full_name || emp.name || 'Member'} className="w-full h-full object-cover" />
                              ) : (
                                (emp.full_name || emp.name || '?').trim().charAt(0)
                              )}
                            </div>
                            <span>{emp.full_name || emp.name}</span>
                          </div>
                        </td>

                        {/* Deparmental Job Role */}
                        <td className="px-4 py-3 text-sm">
                          <span className="font-medium text-blue-600 dark:text-blue-400">
                            {emp.role_title || 'Contributor'}
                          </span>
                        </td>

                        {/* Category */}
                        <td className="px-4 py-3 text-sm">
                          {category === 'Intern' ? (
                            <span className="lozenge bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30 font-semibold text-xs">
                              Intern
                            </span>
                          ) : (
                            <span className="lozenge bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 font-semibold text-xs">
                              Full Time Contributor
                            </span>
                          )}
                        </td>

                        {/* Work Email */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-mono text-xs">
                            <Mail className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                            <span>{emp.email}</span>
                          </div>
                        </td>

                        {/* Active Tasks */}
                        <td className="px-4 py-3">
                          {activeTasks > 0 ? (
                            <span className="lozenge bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 font-mono font-bold">
                              {activeTasks} {activeTasks === 1 ? 'Task' : 'Tasks'}
                            </span>
                          ) : (
                            <span className="lozenge lozenge-default font-mono">
                              0 Tasks
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

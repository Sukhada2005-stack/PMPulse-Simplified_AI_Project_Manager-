import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getAuthToken, getStoredUser, getTabItem, setTabItem } from '../utils/tabSession';
import { Layout, Upload, Loader2, Inbox, Trash2, Plus, Users, X, FileText, UploadCloud, File, UserCheck, DownloadCloud, Folder, Target, AlertTriangle, SearchCheck, Bug, Clock, LayoutList, Calendar, User, CornerDownLeft, MoreHorizontal, Edit2, Grid2x2, ArrowRight, CheckCircle2, List, LayoutGrid, CheckSquare, Layers, TrendingUp, ListFilter, Filter } from 'lucide-react';
import TaskFilterPanel from './TaskFilterPanel';
import TaskGroupButton from './TaskGroupButton';
import TaskGroupedTableBody from './TaskGroupedTableBody';
import TaskBoardSwimlanes from './TaskBoardSwimlanes';
import { LIST_GROUP_FIELDS, BOARD_GROUP_FIELDS, groupTasksByField, getTaskFieldDisplayValue } from '../utils/taskGrouping';
import AICopilotPanel from './AICopilotPanel';
import ExecutiveSprintReportModal from './ExecutiveSprintReportModal';
import ActiveSprintBanner from './ActiveSprintBanner';
import TodaysPriorityStrip from './TodaysPriorityStrip';
import SprintHistoryArchive from './SprintHistoryArchive';
import AccessDeniedToast, { verifyOrgAnalyticsAccess } from './AccessDeniedToast';
import { dedupeActiveSprintTasks, filterAndPinSprintFocusTasks, getSprintTaskUrgency, getSprintTaskTitle } from '../utils/sprintMetrics';
import { getPrioritySurfaceClasses } from '../utils/taskPriorityHighlight';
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

const parseSprintEndDate = (dateStr) => {
  if (!dateStr) return null;
  const direct = new Date(String(dateStr).replace(/Sept/i, 'Sep'));
  if (!isNaN(direct.getTime())) {
    return direct;
  }
  const parts = String(dateStr).trim().split(/[\s-]+/);
  if (parts.length >= 3) {
    const day = parseInt(parts[0], 10);
    const monthStr = parts[1];
    const year = parseInt(parts[2], 10);
    const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
    const month = months[monthStr.toLowerCase().slice(0, 3)];
    if (!isNaN(day) && month !== undefined && !isNaN(year)) {
      return new Date(year, month, day);
    }
  }
  return null;
};

const parseSprintDateISO = (dateStr) => {
  if (!dateStr) return null;
  const str = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const parts = str.split(/[\s-]+/);
  if (parts.length >= 3) {
    const day = parseInt(parts[0], 10);
    const monthStr = parts[1].toLowerCase().slice(0, 4);
    const monthNum = months[monthStr] || months[parts[1].toLowerCase().slice(0, 3)];
    const year = parseInt(parts[2], 10);
    if (!isNaN(day) && monthNum && !isNaN(year)) {
      return `${year}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const direct = new Date(str.replace(/Sept/i, 'Sep'));
  if (!isNaN(direct.getTime())) {
    const y = direct.getFullYear();
    const m = String(direct.getMonth() + 1).padStart(2, '0');
    const d = String(direct.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
};

const isSprintExpired = (config) => {
  if (!config) return true;
  if (config.isCompleted) return true;
  if (config.endTimestamp) {
    return Date.now() > config.endTimestamp;
  }
  if (config.endDateISO) {
    return new Date() > new Date(config.endDateISO);
  }
  if (config.end) {
    const parsed = parseSprintEndDate(config.end);
    if (parsed) return Date.now() > parsed.getTime();
  }
  return false;
};

export default function PMDashboard({ onNavigateTab, onSelectEmployee360, selectedWorkspace, initialSidebarView }) {
  const { user, allUsers, updateUser } = useAuth();
  const [accessDeniedToast, setAccessDeniedToast] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      // Parse the stored user object from login
      const parsed = getStoredUser() || user || null;
      if (parsed) {
        return {
          ...parsed,
          fullName: parsed.fullName || parsed.full_name || parsed.name,
          name: parsed.name || parsed.full_name || parsed.fullName
        };
      }
      return null;
    } catch (error) {
      console.error("Failed to parse user session", error);
      return user ? { ...user, fullName: user.fullName || user.full_name, name: user.name || user.full_name } : null;
    }
  });

  useEffect(() => {
    if (user && !currentUser) {
      setCurrentUser({
        ...user,
        fullName: user.fullName || user.full_name || user.name,
        name: user.name || user.full_name || user.fullName
      });
    }
  }, [user, currentUser]);

  const [sidebarView, setSidebarView] = useState(initialSidebarView || 'workspace');

  useEffect(() => {
    if (initialSidebarView) {
      setSidebarView(initialSidebarView);
    }
  }, [initialSidebarView]);

  const activeWsIdRef = useRef(selectedWorkspace?.id);
  const [overviewFilter, setOverviewFilter] = useState(() => selectedWorkspace?.id ? String(selectedWorkspace.id) : ''); // specific projectId
  const [workspaces, setWorkspaces] = useState([]);
  const [allWorkspacesTasks, setAllWorkspacesTasks] = useState([]);
  const [allWorkspacesDocs, setAllWorkspacesDocs] = useState([]);
  const [showExecutiveReportModal, setShowExecutiveReportModal] = useState(false);

  const fetchAllWorkspacesData = async () => {
    try {
      const res = await api.projects.getAll();
      const projectList = res.projects || [];
      setWorkspaces(projectList);
      setOverviewFilter(prev => {
        if (selectedWorkspace?.id) return String(selectedWorkspace.id);
        if (!prev || prev === 'all' || !projectList.some(p => String(p.id) === String(prev))) {
          return projectList[0]?.id ? String(projectList[0].id) : '';
        }
        return prev;
      });

      const tasksRes = await api.projects.getAllTasks();
      if (tasksRes?.tasks) {
        setAllWorkspacesTasks(tasksRes.tasks);
      }

      const token = getAuthToken();
      const docPromises = projectList.map(p => 
        fetch(`/api/workspaces/${p.id}/docs`, { headers: { 'Authorization': `Bearer ${token}` } })
          .then(r => r.json())
          .then(data => (data.docs || []).map(d => ({ ...d, workspace_id: p.id, project_id: p.id, workspaceId: p.id, projectId: p.id })))
          .catch(() => [])
      );
      const docsArrays = await Promise.all(docPromises);
      setAllWorkspacesDocs(docsArrays.flat());
    } catch (err) {
      console.error('Failed to load global workspaces data:', err);
    }
  };

  useEffect(() => {
    if (selectedWorkspace?.id) {
      setOverviewFilter(String(selectedWorkspace.id));
    }
  }, [selectedWorkspace?.id]);

  useEffect(() => {
    fetchAllWorkspacesData();

    const handleSyncGlobal = () => {
      fetchAllWorkspacesData();
    };

    window.addEventListener('pmpulse_workspaceTasks_updated', handleSyncGlobal);
    window.addEventListener('pmpulse_listTasks_updated', handleSyncGlobal);
    window.addEventListener('pmpulse_boardTasks_updated', handleSyncGlobal);
    window.addEventListener('pmpulse_boardBacklogTasks_updated', handleSyncGlobal);
    window.addEventListener('pmpulse_sprintBacklogTasks_updated', handleSyncGlobal);
    window.addEventListener('pmpulse_projects_updated', handleSyncGlobal);

    return () => {
      window.removeEventListener('pmpulse_workspaceTasks_updated', handleSyncGlobal);
      window.removeEventListener('pmpulse_listTasks_updated', handleSyncGlobal);
      window.removeEventListener('pmpulse_boardTasks_updated', handleSyncGlobal);
      window.removeEventListener('pmpulse_boardBacklogTasks_updated', handleSyncGlobal);
      window.removeEventListener('pmpulse_sprintBacklogTasks_updated', handleSyncGlobal);
      window.removeEventListener('pmpulse_projects_updated', handleSyncGlobal);
    };
  }, [user?.id, overviewFilter]);

  const [activeView, setActiveView] = useState(() => {
    return getTabItem('pmpulse_active_subview') || 'overall';
  });

  useEffect(() => {
    if (activeView) {
      setTabItem('pmpulse_active_subview', activeView);
    }
  }, [activeView]);

  const showOrgRestrictedToast = (featureLabel) => {
    setAccessDeniedToast({
      title: 'Access Denied by Admin',
      message: `${featureLabel} is disabled while your organization workspace is Inactive.`,
    });
  };

  const handleOpenSprintHistory = async () => {
    const allowed = await verifyOrgAnalyticsAccess(user, updateUser);
    if (!allowed) {
      showOrgRestrictedToast('Sprint History');
      return;
    }
    setActiveView('sprint_history');
  };

  const handleOpenExecutiveDeck = async () => {
    const allowed = await verifyOrgAnalyticsAccess(user, updateUser);
    if (!allowed) {
      showOrgRestrictedToast('Executive Deck');
      return;
    }
    setShowExecutiveReportModal(true);
  };

  const userRef = useRef(user);
  const updateUserRef = useRef(updateUser);
  userRef.current = user;
  updateUserRef.current = updateUser;

  useEffect(() => {
    if (activeView !== 'sprint_history') return;
    let cancelled = false;
    verifyOrgAnalyticsAccess(userRef.current, updateUserRef.current).then((allowed) => {
      if (!cancelled && !allowed) {
        setActiveView('list');
        showOrgRestrictedToast('Sprint History');
      }
    });
    return () => { cancelled = true; };
  }, [activeView, user?.id]);
  const [workspaceTasks, setWorkspaceTasks] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_workspaceTasks_${wsId}`, []) : [];
  });
  const [isUploading, setIsUploading] = useState(false);
  const [uploadWarning, setUploadWarning] = useState(null);
  const [isWorkspaceActionsOpen, setIsWorkspaceActionsOpen] = useState(false);
  const [isAddTaskModalOpen, setIsAddTaskModalOpen] = useState(false);
  const [newTaskName, setNewTaskName] = useState('');
  const [listTasks, setListTasks] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_listTasks_${wsId}`, []) : [];
  });
  const [isCreateListTaskOpen, setIsCreateListTaskOpen] = useState(false);
  const [listTaskForm, setListTaskForm] = useState({
    type: 'Task',
    description: '',
    status: 'To Do',
    assignee: '',
    dueDate: '',
    priority: 'Medium'
  });
  const [boardTasks, setBoardTasks] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_boardTasks_${wsId}`, []) : [];
  });
  const [boardBacklogTasks, setBoardBacklogTasks] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_boardBacklogTasks_${wsId}`, []) : [];
  });
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragInfo, setDragInfo] = useState(null);
  const [selectedTasks, setSelectedTasks] = useState([]);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [actionModalTasks, setActionModalTasks] = useState(null);
  const [completedTaskConfirmTarget, setCompletedTaskConfirmTarget] = useState(null);
  const [pullOrigin, setPullOrigin] = useState(null);
  const [isCreationSourceModalOpen, setIsCreationSourceModalOpen] = useState(false);
  const [isBacklogPickerOpen, setIsBacklogPickerOpen] = useState(false);
  const [targetBoardColumn, setTargetBoardColumn] = useState('To Do');
  const [isPullConfirmModalOpen, setIsPullConfirmModalOpen] = useState(false);
  const [sprintConfig, setSprintConfig] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_sprintConfig_${wsId}`, null) : null;
  });
  const [isSprintSetupOpen, setIsSprintSetupOpen] = useState(false);
  const [sprintArchiveRefreshKey, setSprintArchiveRefreshKey] = useState(0);
  const [mySprintFocus, setMySprintFocus] = useState(false);
  const [myProjectLogs, setMyProjectLogs] = useState([]);
  const [myProjectLogsLoading, setMyProjectLogsLoading] = useState(false);
  const boardColumns = ['To Do', 'In Progress', 'In Review', 'Done', 'Remove'];
  const fileInputRef = useRef(null);
  const docsFileInputRef = useRef(null);
  const [sprintBacklogTasks, setSprintBacklogTasks] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_sprintBacklogTasks_${wsId}`, []) : [];
  });
  const [isAddMembersModalOpen, setIsAddMembersModalOpen] = useState(false);
  const [memberTab, setMemberTab] = useState('directory'); // 'directory' or 'email'
  const [emailInput, setEmailInput] = useState('');
  const [workspaceMembers, setWorkspaceMembers] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_workspaceMembers_${wsId}`, []) : [];
  });
  const [workspaceDocs, setWorkspaceDocs] = useState(() => {
    const wsId = selectedWorkspace?.id;
    return wsId ? getSafeStorage(`pmpulse_workspaceDocs_${wsId}`, []) : [];
  });
  const [taskTypes, setTaskTypes] = useState(() => getSafeStorage('pmpulse_taskTypes', ['Task', 'Bug', 'Epic']));
  const [taskStatuses, setTaskStatuses] = useState(() => getSafeStorage('pmpulse_taskStatuses', ['To Do', 'In Progress', 'In Review', 'Done']));

  // ── Jira-Style Task Filtering States (per section) ────────────────────────
  const [activeListFilters, setActiveListFilters] = useState({
    priorities: [],
    dueDate: '',
    types: [],
    statuses: [],
    assignees: []
  });
  const [isActiveListFilterOpen, setIsActiveListFilterOpen] = useState(false);
  const activeListFilterBtnRef = useRef(null);

  const [backlogListFilters, setBacklogListFilters] = useState({
    priorities: [],
    dueDate: '',
    types: [],
    statuses: [],
    assignees: []
  });
  const [isBacklogListFilterOpen, setIsBacklogListFilterOpen] = useState(false);
  const backlogListFilterBtnRef = useRef(null);

  const [activeBoardFilters, setActiveBoardFilters] = useState({
    priorities: [],
    dueDate: '',
    types: [],
    statuses: [],
    assignees: []
  });
  const [isActiveBoardFilterOpen, setIsActiveBoardFilterOpen] = useState(false);
  const activeBoardFilterBtnRef = useRef(null);

  const [backlogBoardFilters, setBacklogBoardFilters] = useState({
    priorities: [],
    dueDate: '',
    types: [],
    statuses: [],
    assignees: []
  });
  const [isBacklogBoardFilterOpen, setIsBacklogBoardFilterOpen] = useState(false);
  const backlogBoardFilterBtnRef = useRef(null);

  const getActiveTaskFilterCount = (f) => {
    if (!f) return 0;
    let c = 0;
    if (f.priorities?.length > 0) c++;
    if (f.dueDate) c++;
    if (f.types?.length > 0) c++;
    if (f.statuses?.length > 0) c++;
    if (f.assignees?.length > 0) c++;
    return c;
  };

  const activeListFilterCount = useMemo(() => getActiveTaskFilterCount(activeListFilters), [activeListFilters]);
  const backlogListFilterCount = useMemo(() => getActiveTaskFilterCount(backlogListFilters), [backlogListFilters]);
  const activeBoardFilterCount = useMemo(() => getActiveTaskFilterCount(activeBoardFilters), [activeBoardFilters]);
  const backlogBoardFilterCount = useMemo(() => getActiveTaskFilterCount(backlogBoardFilters), [backlogBoardFilters]);

  const handleAddCustomType = (newType) => {
    if (!newType) return;
    setTaskTypes(prev => {
      if (prev.includes(newType)) return prev;
      const next = [...prev, newType];
      try { window.localStorage.setItem('pmpulse_taskTypes', JSON.stringify(next)); } catch (e) {}
      return next;
    });
  };

  const handleAddCustomStatus = (newStatus) => {
    if (!newStatus) return;
    setTaskStatuses(prev => {
      if (prev.includes(newStatus)) return prev;
      const next = [...prev, newStatus];
      try { window.localStorage.setItem('pmpulse_taskStatuses', JSON.stringify(next)); } catch (e) {}
      return next;
    });
  };

  const applyTaskFilter = (tasks, filter) => {
    if (!tasks || tasks.length === 0) return [];
    if (!filter) return tasks;

    const hasPriorities = filter.priorities && filter.priorities.length > 0;
    const hasDueDate = filter.dueDate && filter.dueDate.trim() !== '';
    const hasTypes = filter.types && filter.types.length > 0;
    const hasStatuses = filter.statuses && filter.statuses.length > 0;
    const hasAssignees = filter.assignees && filter.assignees.length > 0;

    if (!hasPriorities && !hasDueDate && !hasTypes && !hasStatuses && !hasAssignees) {
      return tasks;
    }

    return tasks.filter(task => {
      // 1. Priority
      if (hasPriorities) {
        const taskPriority = (task.priority || task.Priority || 'Medium').trim().toLowerCase();
        const match = filter.priorities.some(p => p.trim().toLowerCase() === taskPriority);
        if (!match) return false;
      }

      // 2. Due Date
      if (hasDueDate) {
        const rawDue = (task.dueDate || task.due_date || task.Completed || '').trim();
        if (!rawDue || rawDue === '—') return false;

        const target = filter.dueDate.trim(); // YYYY-MM-DD
        let normalized = rawDue;
        if (rawDue.includes('/')) {
          const parts = rawDue.split('/');
          if (parts.length === 3) {
            normalized = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
          }
        }
        if (normalized !== target) return false;
      }

      // 3. Type
      if (hasTypes) {
        const taskType = (task.type || task.Type || 'Task').trim().toLowerCase();
        const match = filter.types.some(t => t.trim().toLowerCase() === taskType);
        if (!match) return false;
      }

      // 4. Status
      if (hasStatuses) {
        const taskStatus = (task.status || task.Status || 'To Do').trim().toLowerCase();
        const match = filter.statuses.some(s => s.trim().toLowerCase() === taskStatus);
        if (!match) return false;
      }

      // 5. Assignee
      if (hasAssignees) {
        const rawAssignee = (task.assignee || task.Responsible || 'Unassigned').trim();
        const isUnassigned = !rawAssignee || rawAssignee.toLowerCase() === 'unassigned';

        const match = filter.assignees.some(sel => {
          if (sel === 'Unassigned') {
            return isUnassigned;
          }
          if (isUnassigned) return false;

          const cleanSel = sel.replace(/\s*\(pm\)$/i, '').trim().toLowerCase();
          const cleanTask = rawAssignee.replace(/\s*\(pm\)$/i, '').trim().toLowerCase();
          return cleanSel === cleanTask || rawAssignee.toLowerCase() === sel.toLowerCase();
        });
        if (!match) return false;
      }

      return true;
    });
  };

  const filteredListTasks = useMemo(() => {
    const base = applyTaskFilter(listTasks, activeListFilters);
    return mySprintFocus ? filterAndPinSprintFocusTasks(base, currentUser || user) : base;
  }, [listTasks, activeListFilters, mySprintFocus, currentUser, user]);
  const filteredSprintBacklogTasks = useMemo(() => applyTaskFilter(sprintBacklogTasks, backlogListFilters), [sprintBacklogTasks, backlogListFilters]);
  const filteredBoardTasks = useMemo(() => {
    const base = applyTaskFilter(boardTasks, activeBoardFilters);
    return mySprintFocus ? filterAndPinSprintFocusTasks(base, currentUser || user) : base;
  }, [boardTasks, activeBoardFilters, mySprintFocus, currentUser, user]);
  const filteredBoardBacklogTasks = useMemo(() => applyTaskFilter(boardBacklogTasks, backlogBoardFilters), [boardBacklogTasks, backlogBoardFilters]);

  const mySprintFocusTasksAll = useMemo(
    () => filterAndPinSprintFocusTasks(dedupeActiveSprintTasks([...listTasks, ...boardTasks]), currentUser || user),
    [listTasks, boardTasks, currentUser, user]
  );
  const mySprintUrgentCount = useMemo(
    () => mySprintFocusTasksAll.filter(t => getSprintTaskUrgency(t).isOverdueOr48h).length,
    [mySprintFocusTasksAll]
  );

  // ── Jira-Style Task Grouping States (per section, pure UI view layer) ──────
  const [activeListGroupBy, setActiveListGroupBy] = useState(null);
  const [backlogListGroupBy, setBacklogListGroupBy] = useState(null);
  const [activeBoardGroupBy, setActiveBoardGroupBy] = useState(null);
  const [backlogBoardGroupBy, setBacklogBoardGroupBy] = useState(null);
  const [collapsedGroups, setCollapsedGroups] = useState({});

  const toggleGroupCollapse = (key) => {
    setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // ── Overall Tasks Priority & KPI Filter State & Calculations ───────────────
  const OVERALL_PRIORITY_OPTIONS = [
    { id: 'all', label: 'All Priorities' },
    { id: 'Highest', label: 'Highest' },
    { id: 'High', label: 'High' },
    { id: 'Medium', label: 'Medium' },
    { id: 'Low', label: 'Low' },
    { id: 'Lowest', label: 'Lowest' },
  ];
  const [overallFilter, setOverallFilter] = useState(null); // null, 'unassigned', 'undated'
  const [overallPriorityFilter, setOverallPriorityFilter] = useState('all'); // 'all', 'Highest', 'High', 'Medium', 'Low', 'Lowest'

  const getResolvedTaskDetails = useMemo(() => {
    const normalizeTitle = (str) => !str ? '' : String(str).trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();
    const activeSprintAndBacklog = [
      ...(listTasks || []),
      ...(boardTasks || []),
      ...(sprintBacklogTasks || []),
      ...(boardBacklogTasks || [])
    ];

    return (task) => {
      if (!task) return {};
      const tTitle = normalizeTitle(task['Issue / Task / Enhancement'] || task.title || task.description || '');
      
      const activeMatch = activeSprintAndBacklog.find(at => 
        (at.id && String(at.id) === String(task.id)) ||
        (at.key && task.key && at.key === task.key) ||
        (tTitle && normalizeTitle(at.task || at.title || at.description || at.taskName || '') === tTitle)
      );

      const displayAssignee = (activeMatch?.assignee && activeMatch.assignee !== 'Unassigned')
        ? activeMatch.assignee
        : (activeMatch?.['Responsible'] && activeMatch['Responsible'] !== 'Unassigned')
          ? activeMatch['Responsible']
          : (task['Responsible'] || task.assignee || task['Added by'] || 'Unassigned');

      const displayStatus = activeMatch?.status || activeMatch?.['Status'] || task['Status'] || task.status || 'To Do';
      const displayDueDate = (activeMatch?.dueDate && activeMatch.dueDate !== '—') 
        ? activeMatch.dueDate 
        : (activeMatch?.['Completed'] && activeMatch['Completed'] !== '—')
          ? activeMatch['Completed']
          : ((task.due_date && task.due_date !== '—') 
              ? task.due_date 
              : ((task.dueDate && task.dueDate !== '—') 
                  ? task.dueDate 
                  : ((task['Completed'] && task['Completed'] !== '—') ? task['Completed'] : '—')));
      const displayPriority = activeMatch?.priority || activeMatch?.['Priority'] || task['Priority'] || task.priority || 'Medium';

      const isUnassigned = !displayAssignee || displayAssignee === 'Unassigned' || String(displayAssignee).trim() === '';
      const isUndated = !displayDueDate || displayDueDate === '—' || displayDueDate === '-' || String(displayDueDate).trim() === '';

      return {
        displayAssignee,
        displayStatus,
        displayDueDate,
        displayPriority,
        isUnassigned,
        isUndated
      };
    };
  }, [listTasks, boardTasks, sprintBacklogTasks, boardBacklogTasks]);

  const overallKpis = useMemo(() => {
    let unassignedCount = 0;
    let undatedCount = 0;

    (workspaceTasks || []).forEach(task => {
      const details = getResolvedTaskDetails(task);
      if (details.isUnassigned) unassignedCount++;
      if (details.isUndated) undatedCount++;
    });

    return {
      unassignedCount,
      undatedCount,
      totalCount: (workspaceTasks || []).length
    };
  }, [workspaceTasks, getResolvedTaskDetails]);

  // Dynamic Metadata for the 3rd KPI block based on selected priority filter
  const priorityKpiMeta = useMemo(() => {
    const key = String(overallPriorityFilter || 'all').toLowerCase();
    switch (key) {
      case 'highest':
        return {
          title: 'Escalated tasks',
          subtext: 'Showing highest priority tasks',
          filterLabel: 'Highest'
        };
      case 'high':
        return {
          title: 'Escalated tasks',
          subtext: 'Showing high priority tasks',
          filterLabel: 'High'
        };
      case 'medium':
        return {
          title: 'Neutral Priority tasks',
          subtext: 'Showing medium priority tasks',
          filterLabel: 'Medium'
        };
      case 'low':
        return {
          title: 'Low Priority tasks',
          subtext: 'Showing low priority tasks',
          filterLabel: 'Low'
        };
      case 'lowest':
        return {
          title: 'Lowest Priority tasks',
          subtext: 'Showing lowest priority tasks',
          filterLabel: 'Lowest'
        };
      default:
        return {
          title: 'Priority tasks',
          subtext: 'Select a priority below to filter',
          filterLabel: 'All'
        };
    }
  }, [overallPriorityFilter]);

  // Calculated count of tasks matching the selected priority filter
  const priorityKpiCount = useMemo(() => {
    if (!overallPriorityFilter || overallPriorityFilter === 'all') {
      return (workspaceTasks || []).length;
    }
    const target = String(overallPriorityFilter).trim().toLowerCase();
    return (workspaceTasks || []).filter(task => {
      const details = getResolvedTaskDetails(task);
      const p = String(details.displayPriority || task['Priority'] || task.priority || 'Medium').trim().toLowerCase();
      if (target === 'highest') {
        return p === 'highest' || p === 'critical' || p === 'urgent';
      }
      if (target === 'high') {
        return p === 'high' || p === 'high priority';
      }
      if (target === 'medium') {
        return p === 'medium';
      }
      if (target === 'low') {
        return p === 'low';
      }
      if (target === 'lowest') {
        return p === 'lowest';
      }
      return p === target;
    }).length;
  }, [workspaceTasks, overallPriorityFilter, getResolvedTaskDetails]);

  const displayedWorkspaceTasks = useMemo(() => {
    return (workspaceTasks || []).filter(task => {
      const details = getResolvedTaskDetails(task);
      
      // 1. KPI Filter (unassigned / undated)
      if (overallFilter === 'unassigned' && !details.isUnassigned) return false;
      if (overallFilter === 'undated' && !details.isUndated) return false;

      // 2. Priority Filter (all / Highest / High / Medium / Low / Lowest)
      if (overallPriorityFilter && overallPriorityFilter !== 'all') {
        const p = String(details.displayPriority || task['Priority'] || task.priority || 'Medium').trim().toLowerCase();
        const target = String(overallPriorityFilter).trim().toLowerCase();
        if (target === 'highest') {
          if (p !== 'highest' && p !== 'critical' && p !== 'urgent') return false;
        } else if (target === 'high') {
          if (p !== 'high' && p !== 'high priority') return false;
        } else if (target === 'medium') {
          if (p !== 'medium') return false;
        } else if (target === 'low') {
          if (p !== 'low') return false;
        } else if (target === 'lowest') {
          if (p !== 'lowest') return false;
        } else {
          if (p !== target) return false;
        }
      }

      return true;
    });
  }, [workspaceTasks, overallFilter, overallPriorityFilter, getResolvedTaskDetails]);

  // Inline Creation State
  const [draftTask, setDraftTask] = useState({ 
    columnId: null, 
    boardType: null, // 'active' or 'backlog'
    title: '', 
    assignee: 'Unassigned', 
    dueDate: '' 
  });

  // Task Detail Modal State
  const [selectedTaskModal, setSelectedTaskModal] = useState(null);

  // Action Menu & Edit States
  const [activeDropdownId, setActiveDropdownId] = useState(null);
  const [editingTaskId, setEditingTaskId] = useState(null);

  // Kanban Board Edit Modal State
  const [boardEditTask, setBoardEditTask] = useState(null);

  const handleOpenBoardEditModal = (e, task) => {
    e.stopPropagation();
    setBoardEditTask({ ...task }); // Create a working copy for the modal
    setActiveDropdownId(null);
  };

  const handleSaveBoardEdit = () => {
    if (!boardEditTask) return;
    const normalizeTitle = (str) => !str ? '' : str.trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();
    const boardTitle = normalizeTitle(boardEditTask.task || boardEditTask.title || boardEditTask['Issue / Task / Enhancement'] || boardEditTask.taskName || boardEditTask.description || '');

    // Safely update the task across all relevant arrays
    const updateArray = (prev) => prev?.map(t => (
      t.id === boardEditTask.id ||
      (t.key && boardEditTask.key && t.key === boardEditTask.key) ||
      (boardTitle && normalizeTitle(t.task || t.title || t.description || t.taskName || '') === boardTitle)
    ) ? { ...t, ...boardEditTask } : t) || [];

    const updateWsArray = (prev) => prev?.map(t => {
      const match = t.id === boardEditTask.id || 
                    (t.key && boardEditTask.key && t.key === boardEditTask.key) ||
                    (boardTitle && normalizeTitle(t['Issue / Task / Enhancement'] || t.title || t.description || '') === boardTitle);
      if (match) {
          const nextDueDate = boardEditTask.dueDate !== undefined ? (boardEditTask.dueDate || '') : (t.dueDate || '');
          return {
            ...t,
            ...boardEditTask,
            'Issue / Task / Enhancement': boardEditTask.task || boardEditTask.title || boardEditTask['Issue / Task / Enhancement'] || boardEditTask.taskName || boardEditTask.description || t['Issue / Task / Enhancement'],
            'Status': boardEditTask.status || t['Status'],
            'status': boardEditTask.status || t.status,
            'Responsible': boardEditTask.assignee || t['Responsible'],
            'assignee': boardEditTask.assignee || t.assignee,
            'Completed': nextDueDate || '—',
            'dueDate': nextDueDate,
            'due_date': nextDueDate,
            'Priority': boardEditTask.priority || t['Priority'],
            'priority': boardEditTask.priority || t.priority
          };
      }
      return t;
    }) || [];

    if (typeof setWorkspaceTasks === 'function') setWorkspaceTasks(updateWsArray);
    if (typeof setListTasks === 'function') setListTasks(updateArray);
    if (typeof setBoardTasks === 'function') setBoardTasks(updateArray);
    if (typeof setBoardBacklogTasks === 'function') setBoardBacklogTasks(updateArray);

    if (selectedWorkspace?.id && boardEditTask) {
      const matchedMember = (workspaceMembers || []).find(m => m.name === boardEditTask.assignee || m.full_name === boardEditTask.assignee || String(m.id) === String(boardEditTask.assignee))
        || ((boardEditTask.assignee === (user?.full_name || user?.name) || boardEditTask.assignee === `${user?.full_name || user?.name} (PM)`) ? user : null);

      api.projects.updateWorkspaceTask(selectedWorkspace.id, boardEditTask.serverId || boardEditTask.id, {
        assignee: boardEditTask.assignee,
        assignee_id: matchedMember?.id,
        status: boardEditTask.status,
        dueDate: boardEditTask.dueDate || null,
        due_date: boardEditTask.dueDate || null,
        title: boardEditTask.task || boardEditTask.title || boardEditTask['Issue / Task / Enhancement'] || boardEditTask.taskName || boardEditTask.description,
        priority: boardEditTask.priority || 'Medium',
        type: boardEditTask.type || 'Task',
        key: boardEditTask.key || boardEditTask.task_key
      }).then(res => {
        const realId = res?.task?.id || boardEditTask.serverId || boardEditTask.id;
        const updateTaskWithId = (t) => (t.id === boardEditTask.id || (t.key && t.key === boardEditTask.key)) ? { ...t, id: realId, serverId: realId, syncStatus: 'synced' } : t;
        setBoardTasks(prev => prev.map(updateTaskWithId));
        setBoardBacklogTasks(prev => prev.map(updateTaskWithId));
        setWorkspaceTasks(prev => prev.map(updateTaskWithId));
      }).catch(err => {
        console.error("Failed to sync board edit to backend:", err);
        const updateTaskFail = (t) => (t.id === boardEditTask.id || (t.key && t.key === boardEditTask.key)) ? { ...t, syncStatus: 'failed' } : t;
        setBoardTasks(prev => prev.map(updateTaskFail));
        setBoardBacklogTasks(prev => prev.map(updateTaskFail));
        setWorkspaceTasks(prev => prev.map(updateTaskFail));
      });
    }

    setBoardEditTask(null);
  };

  // Global Click Listener for Dropdowns and Edit Mode
  useEffect(() => {
    const handleClickOutside = (e) => {
      // 1. Close the action menu if clicking outside of it
      if (!e.target.closest('.action-menu-container')) {
        setActiveDropdownId(null);
      }

      // 2. Revoke edit privileges if clicking outside the SPECIFIC task being edited
      if (!e.target.closest('.editing-active') && !e.target.closest('.action-menu-container')) {
        setEditingTaskId(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggleActionMenu = (e, taskId) => {
    e.stopPropagation();
    setActiveDropdownId(prev => prev === taskId ? null : taskId);
  };

  const handleEnableEdit = (e, taskId) => {
    e.stopPropagation();
    setEditingTaskId(taskId);
    setActiveDropdownId(null);
  };

  const handleDeleteTask = (e, taskId) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this task?')) return;
    const taskToDelete = (workspaceTasks || []).find(t => t.id === taskId) ||
                         (listTasks || []).find(t => t.id === taskId) ||
                         (boardTasks || []).find(t => t.id === taskId);

    if (typeof setWorkspaceTasks === 'function') setWorkspaceTasks(prev => prev.filter(t => t.id !== taskId));
    if (typeof setListTasks === 'function') setListTasks(prev => prev.filter(t => t.id !== taskId));
    if (typeof setBoardTasks === 'function') setBoardTasks(prev => prev.filter(t => t.id !== taskId));
    if (typeof setBoardBacklogTasks === 'function') setBoardBacklogTasks(prev => prev.filter(t => t.id !== taskId));
    setActiveDropdownId(null);

    if (selectedWorkspace?.id && taskId) {
      const targetId = taskToDelete?.serverId || taskId;
      api.projects.deleteWorkspaceTask(selectedWorkspace.id, targetId)
        .catch(err => console.error("Failed to delete task from backend:", err));
    }
  };

  // Push to localStorage to trigger cross-tab sync in other windows
  useEffect(() => {
    try {
      if (selectedWorkspace?.id && activeWsIdRef.current === selectedWorkspace.id) {
        localStorage.setItem(`pmpulse_workspaceDocs_${selectedWorkspace.id}`, JSON.stringify(workspaceDocs));
      }
    } catch (e) {
      console.warn("Could not save docs to localStorage (may exceed quota):", e);
    }
  }, [workspaceDocs, selectedWorkspace?.id]);

  // Cross-tab synchronization for live UI updates
  useEffect(() => {
    const handleStorageChange = (e) => {
      const wsId = selectedWorkspace?.id;
      if (!wsId) return;
      if (e.key === `pmpulse_workspaceTasks_${wsId}` && e.newValue) {
        try { setWorkspaceTasks(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
      // Add Document Sync Listener
      if (e.key === `pmpulse_workspaceDocs_${wsId}` && e.newValue) {
        try { setWorkspaceDocs(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
      if (e.key === `pmpulse_boardBacklogTasks_${wsId}` && e.newValue) {
        try { setBoardBacklogTasks(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
      if (e.key === `pmpulse_boardTasks_${wsId}` && e.newValue) {
        try { setBoardTasks(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
      if (e.key === `pmpulse_listTasks_${wsId}` && e.newValue) {
        try { setListTasks(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
      if (e.key === `pmpulse_sprintBacklogTasks_${wsId}` && e.newValue) {
        try { setSprintBacklogTasks(JSON.parse(e.newValue)); } catch (err) { console.error(err); }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [selectedWorkspace?.id]);

  useEffect(() => { try { window.localStorage.setItem('pmpulse_taskTypes', JSON.stringify(taskTypes)); } catch (e) {} }, [taskTypes]);
  useEffect(() => { try { window.localStorage.setItem('pmpulse_taskStatuses', JSON.stringify(taskStatuses)); } catch (e) {} }, [taskStatuses]);
  useEffect(() => {
    if (!selectedWorkspace?.id || activeWsIdRef.current !== selectedWorkspace.id) return;
    try { window.localStorage.setItem(`pmpulse_boardTasks_${selectedWorkspace.id}`, JSON.stringify(boardTasks)); } catch (e) {}
  }, [boardTasks, selectedWorkspace?.id]);

  useEffect(() => {
    if (!selectedWorkspace?.id || activeWsIdRef.current !== selectedWorkspace.id) return;
    try { window.localStorage.setItem(`pmpulse_listTasks_${selectedWorkspace.id}`, JSON.stringify(listTasks)); } catch (e) {}
  }, [listTasks, selectedWorkspace?.id]);

  useEffect(() => {
    if (!selectedWorkspace?.id || activeWsIdRef.current !== selectedWorkspace.id) return;
    try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${selectedWorkspace.id}`, JSON.stringify(boardBacklogTasks)); } catch (e) {}
  }, [boardBacklogTasks, selectedWorkspace?.id]);

  useEffect(() => {
    if (!selectedWorkspace?.id || activeWsIdRef.current !== selectedWorkspace.id) return;
    try { window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${selectedWorkspace.id}`, JSON.stringify(sprintBacklogTasks)); } catch (e) {}
  }, [sprintBacklogTasks, selectedWorkspace?.id]);

  useEffect(() => {
    if (!selectedWorkspace?.id || activeWsIdRef.current !== selectedWorkspace.id) return;
    try { window.localStorage.setItem(`pmpulse_workspaceTasks_${selectedWorkspace.id}`, JSON.stringify(workspaceTasks)); } catch (e) {}
  }, [workspaceTasks, selectedWorkspace?.id]);

  const handleInlineUpdate = (taskId, field, value) => {
    // Handle custom additions
    if (field === 'type' && value === '+ Type') {
      const newType = window.prompt('Enter new task type:');
      if (newType && newType.trim()) {
        setTaskTypes(prev => Array.from(new Set([...prev, newType.trim()])));
        value = newType.trim();
      } else return;
    }
    if (field === 'status' && value === '+ State') {
      const newState = window.prompt('Enter new status:');
      if (newState && newState.trim()) {
        setTaskStatuses(prev => Array.from(new Set([...prev, newState.trim()])));
        value = newState.trim();
      } else return;
    }

    // Find current task before state update to capture correct attributes
    const currentTask = listTasks.find(t => t.id === taskId) || 
                        sprintBacklogTasks.find(t => t.id === taskId) ||
                        boardTasks.find(t => t.id === taskId) ||
                        boardBacklogTasks.find(t => t.id === taskId) ||
                        workspaceTasks.find(t => t.id === taskId);

    const normalizeTaskTitle = (str) => !str ? '' : str.trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();

    const taskTitle = getSprintTaskTitle(currentTask);
    const cleanTitle = normalizeTaskTitle(taskTitle);
    const isTitleField = field === 'title' || field === 'description';

    const applyInlinePatch = (t) => {
      if (t.id !== taskId) return t;
      if (isTitleField) {
        return {
          ...t,
          title: value,
          task: value,
          taskName: value,
          'Issue / Task / Enhancement': value,
          ...(field === 'description' ? { description: value } : {}),
        };
      }
      return { ...t, [field]: value };
    };

    // Sync Sprint List & Backlogs & Boards
    setListTasks(prev => prev.map(applyInlinePatch));
    setSprintBacklogTasks(prev => prev.map(applyInlinePatch));
    setBoardTasks(prev => prev.map(applyInlinePatch));
    setBoardBacklogTasks(prev => prev.map(applyInlinePatch));
    
    // Find matching workspace task to preserve database ID if current task had a pseudo-id
    const matchingWs = workspaceTasks.find(t => 
      t.id === taskId ||
      (t.key && currentTask?.key && t.key === currentTask.key) ||
      (cleanTitle && normalizeTaskTitle(t['Issue / Task / Enhancement'] || t.title || t.description || '') === cleanTitle)
    );
    const effectiveDbId = currentTask?.serverId || (matchingWs?.id && !isNaN(Number(matchingWs.id)) && Number(matchingWs.id) < 1000000000 ? matchingWs.id : taskId);

    // Sync Master Backlog Data Mapping (matches by id OR key OR normalized title)
    setWorkspaceTasks(prev => prev.map(t => {
      const match = t.id === taskId || 
                    (t.key && currentTask?.key && t.key === currentTask.key) ||
                    (cleanTitle && normalizeTaskTitle(t['Issue / Task / Enhancement'] || t.title || t.description || '') === cleanTitle);
      if (match) {
        const updatedTask = applyInlinePatch(t);
        if (isTitleField) {
          updatedTask['Issue / Task / Enhancement'] = value;
          updatedTask.title = value;
          updatedTask.task = value;
          updatedTask.taskName = value;
        }
        if (field === 'status' || field === 'Status') {
          updatedTask['Status'] = value;
          updatedTask.status = value;
        }
        if (field === 'assignee' || field === 'Responsible') {
          updatedTask['Responsible'] = value;
          updatedTask.assignee = value;
        }
        if (field === 'dueDate' || field === 'Completed') {
          updatedTask['Completed'] = value;
          updatedTask.dueDate = value;
        }
        if (field === 'priority' || field === 'Priority') {
          updatedTask['Priority'] = value;
          updatedTask.priority = value;
        }
        if (field === 'type' || field === 'Type') {
          updatedTask['Type'] = value;
          updatedTask.type = value;
        }
        return updatedTask;
      }
      return t;
    }));

    if (selectedWorkspace?.id) {
      const effectiveAssignee = (field === 'assignee' || field === 'Responsible') ? value : (currentTask?.assignee || currentTask?.['Responsible']);
      const matchedMember = (workspaceMembers || []).find(m => m.name === effectiveAssignee || m.full_name === effectiveAssignee || String(m.id) === String(effectiveAssignee))
        || ((effectiveAssignee === (user?.full_name || user?.name) || effectiveAssignee === `${user?.full_name || user?.name} (PM)`) ? user : null);

      const payload = {
        ...(isTitleField ? {} : { [field]: value }),
        title: isTitleField ? value : taskTitle,
        assignee: effectiveAssignee,
        assignee_id: matchedMember?.id,
        status: (field === 'status' || field === 'Status') ? value : (currentTask?.status || currentTask?.['Status']),
        dueDate: (field === 'dueDate' || field === 'Completed') ? value : (currentTask?.dueDate || currentTask?.['Completed']),
        priority: (field === 'priority' || field === 'Priority') ? value : (currentTask?.priority || currentTask?.['Priority'] || 'Medium'),
        type: (field === 'type' || field === 'Type') ? value : (currentTask?.type || currentTask?.['Type'] || 'Task'),
        key: currentTask?.key || currentTask?.task_key
      };

      api.projects.updateWorkspaceTask(selectedWorkspace.id, effectiveDbId, payload)
        .then(res => {
          const realId = res?.task?.id || effectiveDbId;
          const updateTaskWithId = (t) => (t.id === taskId || (t.key && currentTask?.key && t.key === currentTask.key)) ? { ...t, id: realId, serverId: realId, syncStatus: 'synced' } : t;
          setListTasks(prev => prev.map(updateTaskWithId));
          setBoardTasks(prev => prev.map(updateTaskWithId));
          setBoardBacklogTasks(prev => prev.map(updateTaskWithId));
          setWorkspaceTasks(prev => prev.map(updateTaskWithId));
        })
        .catch(err => {
          console.error("Failed to sync inline update to backend:", err);
          const updateTaskFail = (t) => (t.id === taskId || (t.key && currentTask?.key && t.key === currentTask.key)) ? { ...t, syncStatus: 'failed' } : t;
          setListTasks(prev => prev.map(updateTaskFail));
          setBoardTasks(prev => prev.map(updateTaskFail));
          setBoardBacklogTasks(prev => prev.map(updateTaskFail));
          setWorkspaceTasks(prev => prev.map(updateTaskFail));
        });
    }
  };



  const handleDownloadDoc = (doc) => {
    if (!doc.dataUrl) return;
    const link = document.createElement('a');
    link.href = doc.dataUrl;
    link.download = doc.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenInNewTab = (doc) => {
    if (!doc.dataUrl) return;
    try {
      const parts = doc.dataUrl.split(',');
      if (parts.length < 2) {
        handleDownloadDoc(doc);
        return;
      }
      const mimeString = parts[0].split(':')[1]?.split(';')[0] || 'application/octet-stream';
      const byteString = atob(parts[1]);
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) {
        ia[i] = byteString.charCodeAt(i);
      }
      const blob = new Blob([ab], { type: mimeString });
      const blobUrl = URL.createObjectURL(blob);
      const newWin = window.open(blobUrl, '_blank');
      if (!newWin) {
        handleDownloadDoc(doc);
      }
    } catch (err) {
      console.error('Failed to open document, falling back to download:', err);
      handleDownloadDoc(doc);
    }
  };

  const handleDocsUpload = (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const ext = file.name.split('.').pop().toLowerCase();
        const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
        
        const newDoc = {
          id: `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          extension: ext,
          size: Number(sizeMB) > 1 ? `${sizeMB} MB` : `${(file.size / 1024).toFixed(0)} KB`,
          uploadDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
          dataUrl: event.target.result // Base64 encoded string
        };
        
        setWorkspaceDocs(prev => [newDoc, ...prev]);

        // Persist to backend database
        if (selectedWorkspace?.id) {
          const token = getAuthToken();
          fetch(`/api/workspaces/${selectedWorkspace.id}/docs`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(newDoc)
          })
            .then(res => res.json())
            .then(data => {
              if (data?.doc?.id) {
                setWorkspaceDocs(prev => prev.map(d => d.id === newDoc.id ? { ...d, id: data.doc.id } : d));
              }
            })
            .catch(err => console.error('Failed to save document to database:', err));
        }
      };
      reader.readAsDataURL(file); // Trigger the read
    });
    
    if (docsFileInputRef.current) docsFileInputRef.current.value = '';
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDeleteDoc = (e, id) => {
    e.stopPropagation();
    setWorkspaceDocs(prev => prev.filter(doc => String(doc.id) !== String(id)));
    if (selectedWorkspace?.id) {
      const token = getAuthToken();
      fetch(`/api/workspaces/${selectedWorkspace.id}/docs/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }).catch(err => console.error('Failed to delete document from database:', err));
    }
  };

  const [workspaceDirectory, setWorkspaceDirectory] = useState([]);
  const [selectedDirectoryUsers, setSelectedDirectoryUsers] = useState([]);
  const [isCheckMembersModalOpen, setIsCheckMembersModalOpen] = useState(false);
  const [isRemoveMemberMode, setIsRemoveMemberMode] = useState(false);
  const [membersToRemove, setMembersToRemove] = useState([]);

  const handleRemoveSelectedMembers = async () => {
    if (selectedWorkspace?.id) {
      for (const identifier of membersToRemove) {
        const m = workspaceMembers.find(mem => (mem.id === identifier || mem.email === identifier));
        if (m && m.id) {
          try {
            await api.projects.removeMember(selectedWorkspace.id, m.id);
          } catch (e) {
            console.error('Failed to remove member from backend:', e);
          }
        }
      }
    }
    setWorkspaceMembers(prev => prev.filter(m => !membersToRemove.includes(m.id || m.email)));
    setIsRemoveMemberMode(false);
    setMembersToRemove([]);
  };

  useEffect(() => {
    const fetchDirectory = async () => {
      try {
        const res = await api.employees.getAll();
        setWorkspaceDirectory(res.employees || []);
      } catch (err) {
        console.error('Failed to fetch workforce directory:', err);
      }
    };
    fetchDirectory();
  }, []);

  useEffect(() => {
    try { 
      if (selectedWorkspace?.id) {
        window.localStorage.setItem(`pmpulse_workspaceMembers_${selectedWorkspace.id}`, JSON.stringify(workspaceMembers)); 
      }
    } 
    catch (e) { console.error(e); }
  }, [workspaceMembers, selectedWorkspace?.id]);

  const handleAddMembers = async (e) => {
    e.preventDefault();
    let newMembers = [];

    if (memberTab === 'email' && emailInput.trim()) {
      const newEmails = emailInput.split(',').map(email => email.trim()).filter(Boolean);
      newMembers = newEmails.map(email => ({ 
        id: Date.now() + Math.random(), 
        name: email.split('@')[0], 
        email, 
        role: 'External' 
      }));
    } else if (memberTab === 'directory' && selectedDirectoryUsers.length > 0) {
      if (selectedWorkspace?.id) {
        for (const user of selectedDirectoryUsers) {
          try {
            await api.projects.addMember(selectedWorkspace.id, user.id);
          } catch (err) {
            console.error('Failed to add project member:', err);
          }
        }
      }
      newMembers = selectedDirectoryUsers.map(user => ({ 
        ...user, 
        name: user.full_name || user.name,
        id: user.id || (Date.now() + Math.random()), 
        role: 'Internal' 
      }));
    }

    if (newMembers.length > 0) {
      setWorkspaceMembers(prev => {
        const combined = [...prev, ...newMembers];
        // Deduplicate based on exact email match
        return Array.from(new Map(combined.map(item => [item.email, item])).values());
      });
    }

    setEmailInput('');
    setSelectedDirectoryUsers([]);
    setIsAddMembersModalOpen(false);
  };

  const openAddMemberModal = async () => {
    if (selectedWorkspace?.id) {
      try {
        const [projRes, empRes] = await Promise.all([
          api.projects.getById(selectedWorkspace.id),
          api.employees.getAll()
        ]);
        if (projRes?.project?.members) {
          setWorkspaceMembers(projRes.project.members.map(m => ({ ...m, name: m.full_name || m.name })));
        } else if (selectedWorkspace.members) {
          setWorkspaceMembers(selectedWorkspace.members.map(m => ({ ...m, name: m.full_name || m.name })));
        }
        if (empRes?.employees) {
          setWorkspaceDirectory(empRes.employees);
        }
      } catch (err) {
        console.error("Failed to refresh members or directory for modal:", err);
        if (selectedWorkspace.members) {
          setWorkspaceMembers(selectedWorkspace.members.map(m => ({ ...m, name: m.full_name || m.name })));
        }
      }
    } else {
      setWorkspaceMembers([]);
    }
    setIsAddMembersModalOpen(true);
  };

  const openCheckMembersModal = async () => {
    if (selectedWorkspace?.id) {
      try {
        const projRes = await api.projects.getById(selectedWorkspace.id);
        if (projRes?.project?.members) {
          setWorkspaceMembers(projRes.project.members.map(m => ({ ...m, name: m.full_name || m.name })));
        } else if (selectedWorkspace.members) {
          setWorkspaceMembers(selectedWorkspace.members.map(m => ({ ...m, name: m.full_name || m.name })));
        }
      } catch (err) {
        console.error("Failed to refresh project members for modal:", err);
        if (selectedWorkspace.members) {
          setWorkspaceMembers(selectedWorkspace.members.map(m => ({ ...m, name: m.full_name || m.name })));
        }
      }
    } else {
      setWorkspaceMembers([]);
    }
    setIsCheckMembersModalOpen(true);
  };


  // 1) Wipe & Reload Context Loader on Project Change
  useEffect(() => {
    setOverallFilter(null);
    setOverallPriorityFilter('all');
    const wsId = selectedWorkspace?.id;
    if (!wsId) {
      activeWsIdRef.current = null;
      // Only wipe completely if no project is selected
      setWorkspaceTasks([]);
      setListTasks([]);
      setBoardTasks([]);
      setBoardBacklogTasks([]);
      setWorkspaceDocs([]);
      setWorkspaceMembers([]);
      setSprintBacklogTasks([]);
      return;
    }

    // Immediately load or reset Overall Tasks to prevent previous project tasks from displaying
    setWorkspaceTasks(getSafeStorage(`pmpulse_workspaceTasks_${wsId}`, []));

    // Actively RE-LOAD the specific project's local storage data!
    setListTasks(getSafeStorage(`pmpulse_listTasks_${wsId}`, []));
    setBoardTasks(getSafeStorage(`pmpulse_boardTasks_${wsId}`, []));
    setBoardBacklogTasks(getSafeStorage(`pmpulse_boardBacklogTasks_${wsId}`, []));
    setWorkspaceDocs(getSafeStorage(`pmpulse_workspaceDocs_${wsId}`, []));
    setSprintBacklogTasks(getSafeStorage(`pmpulse_sprintBacklogTasks_${wsId}`, []));

    // Update active project ref so writer effects can safely persist updates for this project
    activeWsIdRef.current = wsId;
    setMySprintFocus(false);
  }, [selectedWorkspace?.id]);

  // Fetch logged-in user's daily logs for this project (Check-In Badge & Personal Sprint Scorecard)
  useEffect(() => {
    const wsId = selectedWorkspace?.id;
    if (!wsId) {
      setMyProjectLogs([]);
      return;
    }
    let cancelled = false;
    setMyProjectLogsLoading(true);
    api.dailyLogs.getMyLogs(wsId)
      .then(res => {
        if (!cancelled && Array.isArray(res?.logs)) {
          setMyProjectLogs(res.logs);
        }
      })
      .catch(() => {
        if (!cancelled) setMyProjectLogs([]);
      })
      .finally(() => {
        if (!cancelled) setMyProjectLogsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedWorkspace?.id]);

  // 2) Strict API Overwrites for Tasks, Docs, and Members
  useEffect(() => {
    const targetWsId = selectedWorkspace?.id;
    if (!targetWsId) return; 

    const token = getAuthToken();

    // Fetch Tasks with strict overwrite
    fetch(`/api/workspaces/${targetWsId}/tasks`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (selectedWorkspace?.id === targetWsId && Array.isArray(data.tasks)) {
          const currentList = getSafeStorage(`pmpulse_listTasks_${targetWsId}`, []);
          const currentBoard = getSafeStorage(`pmpulse_boardTasks_${targetWsId}`, []);
          const currentBacklog = getSafeStorage(`pmpulse_sprintBacklogTasks_${targetWsId}`, []);
          const currentBoardBacklog = getSafeStorage(`pmpulse_boardBacklogTasks_${targetWsId}`, []);
          const activeTasks = [...currentList, ...currentBoard, ...currentBacklog, ...currentBoardBacklog];
          const normalizeTitle = (str) => !str ? '' : str.trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();

          // Reconcile sprintConfig & active/backlog sprint scopes with SQLite
          const localSprintCfg = getSafeStorage(`pmpulse_sprintConfig_${targetWsId}`, null);
          if (data.sprintConfig) {
            setSprintConfig(data.sprintConfig);
            try { window.localStorage.setItem(`pmpulse_sprintConfig_${targetWsId}`, JSON.stringify(data.sprintConfig)); } catch (e) {}
          } else if (localSprintCfg) {
            api.projects.updateSprint(targetWsId, {
              sprintConfig: localSprintCfg,
              activeTasks: [...currentList, ...currentBoard],
              backlogTasks: [...currentBacklog, ...currentBoardBacklog],
            }).catch(() => {});
          }

          const dbActiveTasks = data.tasks.filter(t => t.sprint_scope === 'active');
          const combinedLocalActive = [...currentList, ...currentBoard];
          const isSameTaskRef = (a, b) => {
            const aTitle = normalizeTitle(a?.task || a?.title || a?.description || a?.taskName || a?.['Issue / Task / Enhancement'] || '');
            const bTitle = normalizeTitle(b?.task || b?.title || b?.description || b?.taskName || b?.['Issue / Task / Enhancement'] || '');
            return (
              (a?.id && b?.id && String(a.id) === String(b.id)) ||
              (a?.serverId && b?.id && String(a.serverId) === String(b.id)) ||
              (a?.key && b?.key && a.key === b.key) ||
              (aTitle && bTitle && aTitle === bTitle)
            );
          };

          if (currentList.length === 0 && currentBoard.length === 0 && dbActiveTasks.length > 0 && !data.sprintConfig?.isCompleted) {
            setListTasks(dbActiveTasks);
            try { window.localStorage.setItem(`pmpulse_listTasks_${targetWsId}`, JSON.stringify(dbActiveTasks)); } catch (e) {}
          }

          // 1. Reconcile existing local tasks that match a DB row by title/key to use the real database ID
          const matchRealId = (items) => items.map(item => {
            if (typeof item.id === 'number' && item.id < 1000000000) return item;
            const itemTitle = normalizeTitle(item.task || item.title || item.description || item.taskName || item['Issue / Task / Enhancement'] || '');
            const found = data.tasks.find(dbT => 
              (dbT.key && item.key && dbT.key === item.key) ||
              (itemTitle && normalizeTitle(dbT.title || dbT['Issue / Task / Enhancement'] || '') === itemTitle)
            );
            return found ? { ...item, id: found.id, serverId: found.id, priority: item.priority || found.priority || 'Medium', type: item.type || found.type || 'Task' } : item;
          });
          setListTasks(prev => {
            const next = matchRealId(prev);
            try { window.localStorage.setItem(`pmpulse_listTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
            return next;
          });
          setBoardTasks(prev => {
            const next = matchRealId(prev);
            try { window.localStorage.setItem(`pmpulse_boardTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
            return next;
          });
          setBoardBacklogTasks(prev => {
            const next = matchRealId(prev);
            try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
            return next;
          });
          setSprintBacklogTasks(prev => {
            const next = matchRealId(prev);
            try { window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
            return next;
          });

          // 2. Option A: Identify local tasks not yet persisted in SQLite and silently batch-sync them
          const unsyncedTasks = activeTasks.filter(at => {
            const atTitle = normalizeTitle(at.task || at.title || at.description || at.taskName || at['Issue / Task / Enhancement'] || '');
            if (!atTitle) return false;
            return !data.tasks.some(dbT => 
              (dbT.id && String(dbT.id) === String(at.id)) ||
              (dbT.key && at.key && dbT.key === at.key) ||
              (atTitle && normalizeTitle(dbT.title || dbT['Issue / Task / Enhancement'] || '') === atTitle)
            );
          });

          if (unsyncedTasks.length > 0) {
            const enrichedUnsynced = unsyncedTasks.map(t => {
              const aName = t.assignee || t['Responsible'];
              const matchedMember = (workspaceMembers || []).find(m => m.name === aName || m.full_name === aName || String(m.id) === String(aName))
                || ((aName === (user?.full_name || user?.name) || aName === `${user?.full_name || user?.name} (PM)`) ? user : null);
              const isInLocalActive = combinedLocalActive.some(at => isSameTaskRef(at, t));
              const isInLocalBacklog = [...currentBacklog, ...currentBoardBacklog].some(bt => isSameTaskRef(bt, t));
              const sprint_scope = isInLocalActive ? 'active' : (isInLocalBacklog ? 'backlog' : (t.sprint_scope || 'overall'));
              return { ...t, assignee_id: matchedMember?.id || t.assignee_id, sprint_scope };
            });

            api.projects.syncWorkspaceTasks(targetWsId, enrichedUnsynced)
              .then(syncRes => {
                let updatedActiveList = combinedLocalActive;
                if (syncRes && Array.isArray(syncRes.synced)) {
                  const idMap = new Map();
                  syncRes.synced.forEach(s => {
                    if (s.originalId) idMap.set(String(s.originalId), s.id);
                  });
                  const updateIds = (items) => items.map(item => {
                    const mappedId = idMap.get(String(item.id));
                    return mappedId ? { ...item, id: mappedId, serverId: mappedId, syncStatus: 'synced' } : item;
                  });
                  updatedActiveList = updateIds(combinedLocalActive);
                  setListTasks(prev => {
                    const next = updateIds(prev);
                    try { window.localStorage.setItem(`pmpulse_listTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
                    return next;
                  });
                  setBoardTasks(prev => {
                    const next = updateIds(prev);
                    try { window.localStorage.setItem(`pmpulse_boardTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
                    return next;
                  });
                  setBoardBacklogTasks(prev => {
                    const next = updateIds(prev);
                    try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
                    return next;
                  });
                  setSprintBacklogTasks(prev => {
                    const next = updateIds(prev);
                    try { window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${targetWsId}`, JSON.stringify(next)); } catch (e) {}
                    return next;
                  });

                  fetch(`/api/workspaces/${targetWsId}/tasks`, { headers: { 'Authorization': `Bearer ${token}` } })
                    .then(r => r.json())
                    .then(freshData => {
                      if (freshData && Array.isArray(freshData.tasks)) {
                        setWorkspaceTasks(freshData.tasks);
                        try { window.localStorage.setItem(`pmpulse_workspaceTasks_${targetWsId}`, JSON.stringify(freshData.tasks)); } catch (e) {}
                        window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));
                      }
                    })
                    .catch(() => {});
                }
                if (updatedActiveList.length > 0) {
                  api.projects.updateSprint(targetWsId, {
                    sprintConfig: data.sprintConfig || localSprintCfg || undefined,
                    activeTasks: updatedActiveList,
                    backlogTasks: [...currentBacklog, ...currentBoardBacklog],
                    resetExistingActiveToOverall: true,
                  }).catch(() => {});
                }
              })
              .catch(err => {
                console.error("Auto-sync existing local tasks error:", err);
                const markFailed = (items) => items.map(item => {
                  const isUnsynced = unsyncedTasks.some(u => u.id === item.id || (u.key && u.key === item.key));
                  return isUnsynced ? { ...item, syncStatus: 'failed' } : item;
                });
                setListTasks(prev => markFailed(prev));
                setBoardTasks(prev => markFailed(prev));
                setBoardBacklogTasks(prev => markFailed(prev));
                setSprintBacklogTasks(prev => markFailed(prev));
              });
          } else if (combinedLocalActive.length > 0) {
            const hasDbMismatch =
              dbActiveTasks.length !== combinedLocalActive.length ||
              combinedLocalActive.some(at => !dbActiveTasks.some(dbT => isSameTaskRef(at, dbT)));
            if (hasDbMismatch) {
              api.projects.updateSprint(targetWsId, {
                sprintConfig: data.sprintConfig || localSprintCfg || undefined,
                activeTasks: combinedLocalActive,
                backlogTasks: [...currentBacklog, ...currentBoardBacklog],
                resetExistingActiveToOverall: true,
              }).catch(() => {});
            }
          }

          const reconciled = data.tasks.map(t => {
            const tTitle = normalizeTitle(t['Issue / Task / Enhancement'] || t.title || t.description || '');
            const activeMatch = activeTasks.find(at => 
              (at.id && String(at.id) === String(t.id)) ||
              (at.key && t.key && at.key === t.key) ||
              (tTitle && normalizeTitle(at.task || at.title || at.description || at.taskName || '') === tTitle)
            );
            const activeAssignee = activeMatch?.assignee || activeMatch?.['Responsible'];
            const activeStatus = activeMatch?.status || activeMatch?.['Status'];
            const activeDueDate = (activeMatch?.dueDate && activeMatch.dueDate !== '—') 
              ? activeMatch.dueDate 
              : (activeMatch?.['Completed'] && activeMatch['Completed'] !== '—' ? activeMatch['Completed'] : null);
            const activePriority = activeMatch?.priority || activeMatch?.['Priority'];
            const activeType = activeMatch?.type || activeMatch?.['Type'];

            const effectiveAssignee = (activeAssignee && activeAssignee !== 'Unassigned') ? activeAssignee : (t['Responsible'] || t.assignee || 'Unassigned');
            const effectiveStatus = activeStatus || t['Status'] || t.status || 'To Do';
            const effectiveDueDate = activeDueDate 
              ? activeDueDate 
              : ((t.due_date && t.due_date !== '—') 
                  ? t.due_date 
                  : ((t.dueDate && t.dueDate !== '—') 
                      ? t.dueDate 
                      : ((t['Completed'] && t['Completed'] !== '—') ? t['Completed'] : '—')));
            const effectivePriority = activePriority || t['Priority'] || t.priority || 'Medium';
            const effectiveType = activeType || t['Type'] || t.type || 'Task';

            return {
              ...t,
              'Responsible': effectiveAssignee,
              assignee: effectiveAssignee,
              'Status': effectiveStatus,
              status: effectiveStatus,
              'Completed': effectiveDueDate,
              dueDate: effectiveDueDate !== '—' ? effectiveDueDate : '',
              due_date: effectiveDueDate !== '—' ? effectiveDueDate : '',
              'Priority': effectivePriority,
              priority: effectivePriority,
              'Type': effectiveType,
              type: effectiveType,
              key: t.key || t.task_key || `VVM-${t.id}`
            };
          });

          setWorkspaceTasks(reconciled);
          try {
            window.localStorage.setItem(`pmpulse_workspaceTasks_${targetWsId}`, JSON.stringify(reconciled));
          } catch (e) {}
        }
      })
      .catch(err => {
        console.error("Error fetching tasks:", err);
      });

    // Fetch Documents with strict overwrite
    fetch(`/api/workspaces/${targetWsId}/docs`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (selectedWorkspace?.id === targetWsId && Array.isArray(data.docs)) {
          setWorkspaceDocs(data.docs);
          try {
            window.localStorage.setItem(`pmpulse_workspaceDocs_${targetWsId}`, JSON.stringify(data.docs));
          } catch (e) {}
        }
      })
      .catch(err => {
        console.error("Error fetching docs:", err);
      });

    // Fetch Members strictly from api.projects.getById
    api.projects.getById(selectedWorkspace.id)
      .then(res => {
        if (res.project?.members) {
          const membersWithNames = res.project.members.map(m => ({
            ...m,
            name: m.full_name || m.name
          }));
          setWorkspaceMembers(membersWithNames);
        } else {
          setWorkspaceMembers([]);
        }
      })
      .catch(err => {
        console.error("Error fetching project members:", err);
        setWorkspaceMembers([]);
      });
  }, [selectedWorkspace?.id]);

  const autoCompleteSprintInternal = () => {
    completeSprintAndArchiveToBacklogs({ skipConfirm: true });
  };

  useEffect(() => {
    if (!selectedWorkspace?.id || !sprintConfig) return;
    if (isSprintExpired(sprintConfig) && !sprintConfig.isCompleted) {
      autoCompleteSprintInternal();
    }
    const interval = setInterval(() => {
      if (isSprintExpired(sprintConfig) && !sprintConfig.isCompleted) {
        autoCompleteSprintInternal();
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [selectedWorkspace?.id, sprintConfig]);

  const handleSetSprintDuration = (weeks) => {
    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setDate(startDate.getDate() + (weeks * 7));

    const formatDate = (date) => date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

    const config = {
      start: formatDate(startDate),
      end: formatDate(endDate),
      startDateISO: startDate.toISOString(),
      endDateISO: endDate.toISOString(),
      startTimestamp: startDate.getTime(),
      endTimestamp: endDate.getTime(),
      weeks,
      isCompleted: false
    };
    setSprintConfig(config);
    try {
      if (selectedWorkspace?.id) {
        window.localStorage.setItem(`pmpulse_sprintConfig_${selectedWorkspace.id}`, JSON.stringify(config));
        api.projects.updateSprint(selectedWorkspace.id, {
          sprintConfig: config,
          activeTasks: [...listTasks, ...boardTasks],
          backlogTasks: [...sprintBacklogTasks, ...boardBacklogTasks],
        }).catch(err => console.error('Failed to sync sprint dates:', err));
      }
    } catch (e) {}
    setIsSprintSetupOpen(false);
    setIsCreationSourceModalOpen(true);
  };

  const handleInitiateTaskCreation = (origin = 'list', targetCol = 'To Do', prefillFields = null) => {
    setPullOrigin(origin);
    setTargetBoardColumn(targetCol);
    if (prefillFields && typeof prefillFields === 'object') {
      setListTaskForm(prev => ({ ...prev, status: targetCol || prev.status, ...prefillFields }));
    }

    const expired = isSprintExpired(sprintConfig);
    if (!sprintConfig || sprintConfig.isCompleted || expired) {
      if (expired && sprintConfig && !sprintConfig.isCompleted) {
        autoCompleteSprintInternal();
      }
      setIsSprintSetupOpen(true);
    } else {
      setIsCreationSourceModalOpen(true);
    }
  };

  const routeTasksToView = (tasksToRoute, destination) => {
    const formattedTasks = tasksToRoute.map((t, index) => {
        return {
            id: t.id || (Date.now() + index), // Preserve existing database ID if present
            key: t.key || `VVM-${listTasks.length + boardTasks.length + boardBacklogTasks.length + index + 1}`, // Auto-generate issue key
            type: t.type || 'Task',
            description: t['Issue / Task / Enhancement'] || t.description || t.title || 'Untitled Task',
            status: destination === 'board' || destination === 'boardBacklog' ? 'To Do' : (t['Status'] || t.status || 'To Do'),
            assignee: t['Responsible'] || t.assignee || t['Added by'] || 'Unassigned',
            dueDate: (t.dueDate && t.dueDate !== '—') ? t.dueDate : ((t['Completed'] && t['Completed'] !== '—') ? t['Completed'] : ((t.due_date && t.due_date !== '—') ? t.due_date : '')),
            priority: t['Priority'] || t.priority || 'Medium'
        };
    });
    if (destination === 'list') setListTasks(prev => [...prev, ...formattedTasks]);
    if (destination === 'board') setBoardTasks(prev => [...prev, ...formattedTasks]);
    if (destination === 'boardBacklog' || destination === 'backlog') setBoardBacklogTasks(prev => [...prev, ...formattedTasks]);

    if (selectedWorkspace?.id) {
      const isBacklogDest = destination === 'boardBacklog' || destination === 'backlog';
      api.projects.updateSprint(selectedWorkspace.id, {
        activeTasks: !isBacklogDest ? formattedTasks : undefined,
        backlogTasks: isBacklogDest ? formattedTasks : undefined,
      }).catch(() => {});
    }

    // Cleanup state
    setActionModalTasks(null);
    setSelectedTasks([]);
    setIsMultiSelectMode(false);
  };

  const allBacklogTasks = useMemo(() => {
    const listItems = (sprintBacklogTasks || []).map(t => ({ ...t, backlogSource: 'list' }));
    const boardItems = (boardBacklogTasks || []).map(t => ({ ...t, backlogSource: 'board' }));
    const combined = [...listItems];
    boardItems.forEach(item => {
      if (!combined.some(c => String(c.id) === String(item.id) || (c.key && c.key === item.key))) {
        combined.push(item);
      }
    });
    return combined;
  }, [sprintBacklogTasks, boardBacklogTasks]);

  const handleAddBacklogTaskToActive = (task) => {
    const wsId = selectedWorkspace?.id;
    if (!wsId || !task) return;

    const isBoard = (pullOrigin === 'board' || activeView === 'board');

    if (isBoard) {
      let nextBoard = [...boardTasks];
      if (!nextBoard.some(t => String(t.id) === String(task.id) || (t.key && t.key === task.key))) {
        nextBoard.push({ ...task, status: targetBoardColumn || task.status || 'To Do' });
        setBoardTasks(nextBoard);
        try { window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify(nextBoard)); } catch (e) {}
      }
      const nextBoardBacklog = boardBacklogTasks.filter(t => String(t.id) !== String(task.id) && (!task.key || t.key !== task.key));
      setBoardBacklogTasks(nextBoardBacklog);
      try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(nextBoardBacklog)); } catch (e) {}

      const nextSprintBacklog = sprintBacklogTasks.filter(t => String(t.id) !== String(task.id) && (!task.key || t.key !== task.key));
      setSprintBacklogTasks(nextSprintBacklog);
      try { window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${wsId}`, JSON.stringify(nextSprintBacklog)); } catch (e) {}

      api.projects.updateSprint(wsId, { activeTasks: [task] }).catch(() => {});
    } else {
      let nextList = [...listTasks];
      if (!nextList.some(t => String(t.id) === String(task.id) || (t.key && t.key === task.key))) {
        nextList.push({ ...task });
        setListTasks(nextList);
        try { window.localStorage.setItem(`pmpulse_listTasks_${wsId}`, JSON.stringify(nextList)); } catch (e) {}
      }
      const nextSprintBacklog = sprintBacklogTasks.filter(t => String(t.id) !== String(task.id) && (!task.key || t.key !== task.key));
      setSprintBacklogTasks(nextSprintBacklog);
      try { window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${wsId}`, JSON.stringify(nextSprintBacklog)); } catch (e) {}

      const nextBoardBacklog = boardBacklogTasks.filter(t => String(t.id) !== String(task.id) && (!task.key || t.key !== task.key));
      setBoardBacklogTasks(nextBoardBacklog);
      try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(nextBoardBacklog)); } catch (e) {}

      api.projects.updateSprint(wsId, { activeTasks: [task] }).catch(() => {});
    }
  };

  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    
    // Prevent any other file types from processing
    if (!file.name.endsWith('.xlsx') && file.type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      const typeErr = "Please upload a valid .xlsx file.";
      setUploadWarning({
        message: typeErr,
        missingColumns: [],
        note: null
      });
      alert(typeErr);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    
    setIsUploading(true);
    setUploadWarning(null);
    try {
      const token = getAuthToken();
      // Secure POST request to backend API
      const response = await fetch(`/api/workspaces/${selectedWorkspace.id}/tasks/import`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        },
        body: formData
      });
      const data = await response.json();
      
      if (response.ok && data.tasks) {
        setWorkspaceTasks(data.tasks);
        setUploadWarning(null);
        if (selectedWorkspace?.id) {
          try { window.localStorage.setItem(`pmpulse_workspaceTasks_${selectedWorkspace.id}`, JSON.stringify(data.tasks)); } catch (e) {}
        }
      } else {
        const errorMsg = data.error || "Failed to import tasks.";
        let missing = data.missingColumns || [];
        if (!missing.length && errorMsg.includes("Missing column(s):")) {
          const match = errorMsg.match(/Missing column\(s\):\s*([^.]+)/i);
          if (match && match[1]) {
            missing = match[1].split(',').map(s => s.trim()).filter(Boolean);
          }
        }
        setUploadWarning({
          message: errorMsg,
          missingColumns: missing,
          note: data.note || "It is not necessary that the columns must be filled with data, just the file to be imported must have the columns specified."
        });
      }
    } catch (err) {
      console.error("Upload error", err);
      const errorMsg = "An error occurred during upload. Please try again.";
      setUploadWarning({
        message: errorMsg,
        missingColumns: [],
        note: null
      });
    } finally {
      setIsUploading(false);
      // Reset input to allow re-uploading the same file if needed
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveData = async () => {
    try {
      const token = getAuthToken();
      const response = await fetch(`/api/workspaces/${selectedWorkspace.id}/tasks`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (response.ok) {
        setWorkspaceTasks([]);
        if (selectedWorkspace?.id) {
          try { window.localStorage.removeItem(`pmpulse_workspaceTasks_${selectedWorkspace.id}`); } catch (e) {}
        }
      } else {
        const data = await response.json();
        alert(data.error || "Failed to remove data.");
      }
    } catch (err) {
      console.error("Remove data error", err);
      alert("An error occurred while removing data.");
    }
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    const dateObj = new Date();
    const todayDate = dateObj.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
    
    let newTask = {
      'Issue / Task / Enhancement': newTaskName,
      'title': newTaskName,
      'Added ': todayDate,
      'Status': 'In Progress',
      'status': 'In Progress',
      'Priority': 'Medium',
      'priority': 'Medium',
      'Responsible': user?.full_name || 'Unassigned',
      'assignee': user?.full_name || 'Unassigned',
      'Completed': '—'
    };

    const wsId = selectedWorkspace?.id;
    if (wsId) {
      try {
        const token = getAuthToken();
        const res = await fetch(`/api/workspaces/${wsId}/tasks`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(newTask)
        });
        const data = await res.json();
        if (data.task) {
          newTask.id = data.task.id;
          newTask.key = data.task.task_key || data.task.key;
          newTask.task_key = data.task.task_key || data.task.key;
        }
      } catch (err) {
        console.error('Failed to persist task to database:', err);
      }
    }

    // Update local state immediately for snappy UI reflection
    setWorkspaceTasks(prev => {
      // Ensure we don't duplicate if a cross-tab sync already caught it
      if (prev.some(t => t.id === newTask.id)) return prev;
      const next = [...prev, newTask];
      try {
        if (wsId) {
          window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(next));
        }
      } catch (e) {}
      return next; 
    });
    window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));

    setNewTaskName('');
    setIsAddTaskModalOpen(false);
  };

  const handleAddListTask = async (e) => {
    e.preventDefault();
    const newKey = `VVM-${workspaceTasks.length + 1}`;
    const newId = Date.now();
    const isBacklogOrigin = pullOrigin === 'boardBacklog' || pullOrigin === 'backlog';
    const targetScope = isBacklogOrigin ? 'backlog' : 'active';
    let sprintTask = { ...listTaskForm, id: newId, key: newKey, task_key: newKey, sprint_scope: targetScope };
    
    const todayDate = new Date().toLocaleDateString('en-GB');
    let backlogTask = {
        'Issue / Task / Enhancement': listTaskForm.description,
        'title': listTaskForm.description,
        'Status': listTaskForm.status,
        'status': listTaskForm.status,
        'Responsible': listTaskForm.assignee,
        'assignee': listTaskForm.assignee,
        'Completed': listTaskForm.dueDate,
        'dueDate': listTaskForm.dueDate,
        'due_date': listTaskForm.dueDate,
        'Priority': listTaskForm.priority,
        'priority': listTaskForm.priority,
        'Type': listTaskForm.type,
        'type': listTaskForm.type,
        'Added ': todayDate, 
        'id': newId,
        'key': newKey,
        'task_key': newKey,
        'sprint_scope': targetScope
    };

    const matchedMember = (workspaceMembers || []).find(m => m.name === listTaskForm.assignee || m.full_name === listTaskForm.assignee || String(m.id) === String(listTaskForm.assignee))
      || ((listTaskForm.assignee === (user?.full_name || user?.name) || listTaskForm.assignee === `${user?.full_name || user?.name} (PM)`) ? user : null);
    if (matchedMember?.id) {
      backlogTask.assignee_id = matchedMember.id;
      sprintTask.assignee_id = matchedMember.id;
    }

    const wsId = selectedWorkspace?.id;

    // Persist directly to backend database
    if (wsId) {
      try {
        const data = await api.projects.createWorkspaceTask(wsId, backlogTask);
        if (data && data.task && data.task.id) {
          const realId = data.task.id;
          const realKey = data.task.task_key || data.task.key || newKey;
          sprintTask = { ...sprintTask, id: realId, serverId: realId, key: realKey, task_key: realKey, syncStatus: 'synced' };
          backlogTask = { ...backlogTask, id: realId, serverId: realId, key: realKey, task_key: realKey, syncStatus: 'synced' };
        }
      } catch (error) {
        console.error('Failed to persist task to database:', error);
        sprintTask.syncStatus = 'failed';
        backlogTask.syncStatus = 'failed';
      }
    }

    // Synchronous state & localStorage updates with the finalized task (using real database ID)
    if (pullOrigin === 'boardBacklog' || pullOrigin === 'backlog') {
      setBoardBacklogTasks(prev => {
        const next = [...prev, sprintTask];
        try { if (wsId) window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
        return next;
      });
      window.dispatchEvent(new Event('pmpulse_boardBacklogTasks_updated'));
    } else if (activeView === 'board' || pullOrigin === 'board') { 
      const boardItem = { ...sprintTask, status: targetBoardColumn || sprintTask.status || 'To Do' };
      setBoardTasks(prev => {
        const next = [...prev, boardItem];
        try { if (wsId) window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
        return next;
      }); 
      window.dispatchEvent(new Event('pmpulse_boardTasks_updated'));
    } else { 
      setListTasks(prev => {
        const next = [...prev, sprintTask];
        try { if (wsId) window.localStorage.setItem(`pmpulse_listTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
        return next;
      }); 
      window.dispatchEvent(new Event('pmpulse_listTasks_updated'));
    }

    setWorkspaceTasks(prev => {
      const next = [backlogTask, ...prev];
      try { if (wsId) window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
      return next;
    });
    window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));

    setListTaskForm({ type: 'Task', description: '', status: 'To Do', assignee: '', dueDate: '', priority: 'Medium' }); 
    setIsCreateListTaskOpen(false);
  };

  const handleDragStart = (e, id, sourceDroppableId = 'active') => {
    setDraggedTaskId(id);
    setDragInfo({ id, sourceDroppableId });
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e, destinationDroppableId, targetColumnName, targetGroup = null) => {
    e.preventDefault();
    const taskId = dragInfo?.id || draggedTaskId;
    if (!taskId) return;

    const sourceDroppableId = dragInfo?.sourceDroppableId || 'active';
    const isSourceBacklog = String(sourceDroppableId).includes('backlog-');
    const isDestBacklog = String(destinationDroppableId).includes('backlog-');

    const targetStatus = targetColumnName || (isDestBacklog 
      ? boardColumns.find(c => `backlog-${c.toLowerCase().replace(' ', '')}` === destinationDroppableId) || destinationDroppableId.replace('backlog-', '')
      : destinationDroppableId);

    const movedTask = boardTasks.find(t => t.id === taskId) || boardBacklogTasks.find(t => t.id === taskId) || workspaceTasks.find(t => t.id === taskId);
    const groupField = targetGroup?.field && ['assignee', 'type', 'priority', 'dueDate'].includes(targetGroup.field) ? targetGroup.field : null;
    const rawGroupVal = targetGroup?.value;
    const nextGroupVal = groupField === 'dueDate'
      ? (rawGroupVal === 'No Due Date' ? '' : rawGroupVal)
      : rawGroupVal;
    const shouldUpdateGroupField = Boolean(groupField && getTaskFieldDisplayValue(movedTask, groupField) !== rawGroupVal);

    const applyMovedPatch = (task, includeWsKeys = false) => {
      const next = { ...task, status: targetStatus };
      if (includeWsKeys) next['Status'] = targetStatus;
      if (shouldUpdateGroupField) {
        next[groupField] = nextGroupVal;
        if (includeWsKeys) {
          if (groupField === 'assignee') next['Responsible'] = nextGroupVal;
          if (groupField === 'type') next['Type'] = nextGroupVal;
          if (groupField === 'priority') next['Priority'] = nextGroupVal;
          if (groupField === 'dueDate') {
            next['Completed'] = nextGroupVal;
            next.due_date = nextGroupVal;
          }
        }
      }
      return next;
    };

    if (!isSourceBacklog && !isDestBacklog) {
      setBoardTasks(prev => prev.map(task => task.id === taskId ? applyMovedPatch(task) : task));
    } else if (isSourceBacklog && isDestBacklog) {
      setBoardBacklogTasks(prev => prev.map(task => task.id === taskId ? applyMovedPatch(task) : task));
    } else if (!isSourceBacklog && isDestBacklog) {
      const taskToMove = boardTasks.find(t => t.id === taskId);
      if (taskToMove) {
        setBoardTasks(prev => prev.filter(t => t.id !== taskId));
        setBoardBacklogTasks(prev => [...prev, applyMovedPatch(taskToMove)]);
      }
    } else if (isSourceBacklog && !isDestBacklog) {
      const taskToMove = boardBacklogTasks.find(t => t.id === taskId);
      if (taskToMove) {
        setBoardBacklogTasks(prev => prev.filter(t => t.id !== taskId));
        setBoardTasks(prev => [...prev, applyMovedPatch(taskToMove)]);
      }
    }
    if (shouldUpdateGroupField) {
      setListTasks(prev => prev.map(task => task.id === taskId ? { ...task, [groupField]: nextGroupVal } : task));
      setSprintBacklogTasks(prev => prev.map(task => task.id === taskId ? { ...task, [groupField]: nextGroupVal } : task));
    }

    // Sync in-memory workspaceTasks so Overall Tasks reflects new status & grouped field immediately
    setWorkspaceTasks(prev => prev.map(t => {
      if (t.id === taskId || (t.key && (boardTasks.find(bt => bt.id === taskId)?.key === t.key || boardBacklogTasks.find(bt => bt.id === taskId)?.key === t.key))) {
        return applyMovedPatch(t, true);
      }
      return t;
    }));

    // Fire-and-forget sync drag-and-drop status (and optional grouped field) to database
    if (selectedWorkspace?.id) {
      const effectiveDbId = movedTask?.serverId || taskId;
      const updatePayload = {
        status: targetStatus,
        title: movedTask?.title || movedTask?.description || movedTask?.task || movedTask?.['Issue / Task / Enhancement'],
        key: movedTask?.key || movedTask?.task_key
      };
      if (shouldUpdateGroupField) {
        updatePayload[groupField] = nextGroupVal;
        if (groupField === 'assignee') {
          const matchedMember = (workspaceMembers || []).find(m => m.name === nextGroupVal || m.full_name === nextGroupVal)
            || ((nextGroupVal === (user?.full_name || user?.name) || nextGroupVal === `${user?.full_name || user?.name} (PM)`) ? user : null);
          updatePayload.assignee_id = matchedMember?.id ?? null;
        }
      }
      api.projects.updateWorkspaceTask(selectedWorkspace.id, effectiveDbId, updatePayload).then(res => {
        const updateTaskSuccess = (t) => (t.id === taskId || (t.key && movedTask?.key && t.key === movedTask.key)) ? { ...t, syncStatus: 'synced' } : t;
        setBoardTasks(prev => prev.map(updateTaskSuccess));
        setBoardBacklogTasks(prev => prev.map(updateTaskSuccess));
        setWorkspaceTasks(prev => prev.map(updateTaskSuccess));
      }).catch(err => {
        console.error("Failed to sync drag status to backend:", err);
        const updateTaskFail = (t) => (t.id === taskId || (t.key && movedTask?.key && t.key === movedTask.key)) ? { ...t, syncStatus: 'failed' } : t;
        setBoardTasks(prev => prev.map(updateTaskFail));
        setBoardBacklogTasks(prev => prev.map(updateTaskFail));
        setWorkspaceTasks(prev => prev.map(updateTaskFail));
      });
    }

    setDraggedTaskId(null);
    setDragInfo(null);
  };

  const isTaskMarkedDone = (task) => {
    const norm = String(task?.status || task?.['Status'] || '').trim().toLowerCase();
    return norm === 'done' || norm === 'completed' || norm === 'complete';
  };

  const completeSprintAndArchiveToBacklogs = ({ skipConfirm = false } = {}) => {
    if (sprintConfig?.isCompleted) return;
    if (
      !skipConfirm &&
      !window.confirm(
        'Are you sure you want to complete the active sprint? Active tasks from both List and Board views will move to their respective backlogs, while tasks marked Done will be cleared from the active sprint and preserved in Overall Tasks.'
      )
    ) {
      return;
    }

    const wsId = selectedWorkspace?.id;
    if (!wsId) return;

    const previousSprintConfig = sprintConfig;
    const activeSnapshotPool = [...listTasks, ...boardTasks];

    const normalizeTitleLocal = (str) =>
      !str
        ? ''
        : String(str)
            .trim()
            .replace(/[\u2010-\u2015]/g, '-')
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/\s+/g, ' ')
            .toLowerCase();

    // 1. Sync any completed ("Done") tasks from active List & Board into Overall Tasks (workspaceTasks)
    //    so completed records stay permanently in Overall Tasks with their "Done" status.
    const completedActiveTasks = [...listTasks, ...boardTasks].filter(isTaskMarkedDone);
    if (completedActiveTasks.length > 0) {
      const nextWorkspaceTasks = [...workspaceTasks];
      completedActiveTasks.forEach((doneTask) => {
        const doneTitle = normalizeTitleLocal(
          doneTask.task || doneTask.title || doneTask.taskName || doneTask.description || doneTask['Issue / Task / Enhancement'] || ''
        );
        const matchIdx = nextWorkspaceTasks.findIndex(
          (wt) =>
            (doneTask.id && wt.id && String(wt.id) === String(doneTask.id)) ||
            (doneTask.key && wt.key && wt.key === doneTask.key) ||
            (doneTitle && normalizeTitleLocal(wt['Issue / Task / Enhancement'] || wt.title || wt.description || '') === doneTitle)
        );
        if (matchIdx >= 0) {
          nextWorkspaceTasks[matchIdx] = {
            ...nextWorkspaceTasks[matchIdx],
            status: 'Done',
            Status: 'Done',
            assignee: doneTask.assignee || nextWorkspaceTasks[matchIdx].assignee,
            Responsible: doneTask.assignee || nextWorkspaceTasks[matchIdx]['Responsible'],
            dueDate: doneTask.dueDate || nextWorkspaceTasks[matchIdx].dueDate,
            Completed: doneTask.dueDate || nextWorkspaceTasks[matchIdx]['Completed'],
            priority: doneTask.priority || nextWorkspaceTasks[matchIdx].priority,
            Priority: doneTask.priority || nextWorkspaceTasks[matchIdx]['Priority'],
          };
        } else {
          const titleLabel =
            doneTask['Issue / Task / Enhancement'] || doneTask.task || doneTask.title || doneTask.taskName || doneTask.description || 'Untitled Task';
          nextWorkspaceTasks.push({
            ...doneTask,
            'Issue / Task / Enhancement': titleLabel,
            Status: 'Done',
            status: 'Done',
            Responsible: doneTask.assignee || 'Unassigned',
            assignee: doneTask.assignee || 'Unassigned',
            Completed: doneTask.dueDate || '—',
            dueDate: doneTask.dueDate || '',
            Priority: doneTask.priority || 'Medium',
            priority: doneTask.priority || 'Medium',
            'Added ': doneTask.addedOn || new Date().toLocaleDateString('en-GB'),
          });
        }
      });
      setWorkspaceTasks(nextWorkspaceTasks);
      try {
        window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(nextWorkspaceTasks));
      } catch (e) {}
      window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));
    }

    // 2. Move only non-Done active List tasks into List Backlog (sprintBacklogTasks)
    const nextSprintBacklog = [...sprintBacklogTasks];
    listTasks
      .filter((task) => !isTaskMarkedDone(task))
      .forEach((task) => {
        if (!nextSprintBacklog.some((t) => String(t.id) === String(task.id) || (t.key && t.key === task.key))) {
          nextSprintBacklog.push({
            ...task,
            status: 'To Do',
            sprintNumber: sprintConfig ? `${sprintConfig.start} — ${sprintConfig.end}` : task.sprintNumber || 'Sprint 1',
          });
        }
      });
    setSprintBacklogTasks(nextSprintBacklog);

    // 3. Move only non-Done active Board tasks into Board Backlog (boardBacklogTasks)
    const nextBoardBacklog = [...boardBacklogTasks];
    boardTasks
      .filter((task) => !isTaskMarkedDone(task))
      .forEach((task) => {
        if (!nextBoardBacklog.some((t) => String(t.id) === String(task.id) || (t.key && t.key === task.key))) {
          nextBoardBacklog.push({
            ...task,
            status: 'To Do',
          });
        }
      });
    setBoardBacklogTasks(nextBoardBacklog);

    // 4. Clear Active Sprint tasks from BOTH List and Board views simultaneously
    setListTasks([]);
    setBoardTasks([]);

    const updatedConfig = sprintConfig
      ? { ...sprintConfig, isCompleted: true, completedAt: new Date().toISOString() }
      : { isCompleted: true, completedAt: new Date().toISOString() };
    setSprintConfig(updatedConfig);

    // 5. Persist immutable Sprint Archive snapshot + synchronized backlog/config state
    try {
      window.localStorage.setItem(`pmpulse_listTasks_${wsId}`, JSON.stringify([]));
      window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify([]));
      window.localStorage.setItem(`pmpulse_sprintBacklogTasks_${wsId}`, JSON.stringify(nextSprintBacklog));
      window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(nextBoardBacklog));
      window.localStorage.setItem(`pmpulse_sprintConfig_${wsId}`, JSON.stringify(updatedConfig));
      api.projects.archiveSprint(wsId, {
        sprintConfig: previousSprintConfig || updatedConfig,
        activeTasks: activeSnapshotPool,
        backlogTasks: [...nextSprintBacklog, ...nextBoardBacklog],
        completionMode: skipConfirm ? 'auto_expired' : 'manual',
      })
        .then(() => {
          setSprintArchiveRefreshKey((k) => k + 1);
        })
        .catch((err) => {
          console.error('Failed to archive completed sprint:', err);
          api.projects.updateSprint(wsId, {
            sprintConfig: updatedConfig,
            archiveAllActiveToBacklog: true,
            backlogTasks: [...nextSprintBacklog, ...nextBoardBacklog],
          }).catch(() => {});
        });
    } catch (e) {
      console.error('Failed to persist completed active sprint', e);
    }

    window.dispatchEvent(new Event('pmpulse_listTasks_updated'));
    window.dispatchEvent(new Event('pmpulse_boardTasks_updated'));
    window.dispatchEvent(new Event('pmpulse_boardBacklogTasks_updated'));
  };

  const handleCompleteActiveSprint = () => {
    completeSprintAndArchiveToBacklogs({ skipConfirm: false });
  };

  const kpiData = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const DONE = new Set(['Done', 'Completed', 'Remove', 'completed', 'archived', 'Archived']);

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

    // ── Step 1: Deduplicate rows by task id or key ────────────────────────
    const dedupeById = (arr) => {
      const seen = new Map();
      (arr || []).forEach(t => {
        if (!t) return;
        const key = String(t.id ?? t.key ?? t.title ?? Math.random());
        if (!seen.has(key)) seen.set(key, t);
      });
      return Array.from(seen.values());
    };

    // ── Step 2: Build local task map across all views ──────────────────────
    const localTaskMap = new Map();
    const allLocalTasks = dedupeById([
      ...(workspaceTasks || []),
      ...(listTasks || []),
      ...(boardTasks || []),
      ...(sprintBacklogTasks || []),
      ...(boardBacklogTasks || [])
    ]);

    allLocalTasks.forEach(t => {
      if (t.id != null) localTaskMap.set(String(t.id), t);
      if (t.key != null) localTaskMap.set(String(t.key), t);
      if (t.title) localTaskMap.set(String(t.title).toLowerCase().trim(), t);
      if (t['Issue / Task / Enhancement']) localTaskMap.set(String(t['Issue / Task / Enhancement']).toLowerCase().trim(), t);
      if (t.task) localTaskMap.set(String(t.task).toLowerCase().trim(), t);
      if (t.taskName) localTaskMap.set(String(t.taskName).toLowerCase().trim(), t);
      if (t.description) localTaskMap.set(String(t.description).toLowerCase().trim(), t);
    });

    const mergeTask = (task) => {
      const titleKey = (task.title || task['Issue / Task / Enhancement'] || task.task || task.taskName || task.description || '').toLowerCase().trim();
      const local = localTaskMap.get(String(task.id)) ||
                    (task.key ? localTaskMap.get(String(task.key)) : null) ||
                    (titleKey ? localTaskMap.get(titleKey) : null);
      const merged = local ? { ...task, ...local } : { ...task };
      const due = (merged.dueDate && merged.dueDate !== '—') 
        ? merged.dueDate 
        : ((merged.due_date && merged.due_date !== '—') 
            ? merged.due_date 
            : ((merged['Completed'] && merged['Completed'] !== '—') ? merged['Completed'] : null));
      const prio = merged.priority || merged['Priority'] || 'Medium';
      const stat = merged.status || merged['Status'] || 'To Do';
      return {
        ...merged,
        dueDate: due,
        priority: prio,
        status: stat
      };
    };

    // Determine target task set
    let rawTasks = [];
    if (overviewFilter === 'all') {
      rawTasks = dedupeById(allWorkspacesTasks.length > 0 ? allWorkspacesTasks : workspaceTasks);
    } else {
      const projectScopedTasks = (allWorkspacesTasks || []).filter(t => String(t.project_id) === String(overviewFilter));
      if (String(selectedWorkspace?.id) === String(overviewFilter)) {
        rawTasks = dedupeById((workspaceTasks && workspaceTasks.length > 0) ? workspaceTasks : projectScopedTasks);
      } else {
        const localTasks = getSafeStorage(`pmpulse_workspaceTasks_${overviewFilter}`, []);
        rawTasks = dedupeById(localTasks.length > 0 ? localTasks : projectScopedTasks);
      }
    }

    const dbMerged = rawTasks.map(mergeTask);
    const dbIds = new Set(rawTasks.map(t => String(t.id)));
    const dbKeys = new Set(rawTasks.map(t => (t.key || t.task_key || '').trim().toLowerCase()).filter(Boolean));
    const normalizeTaskTitle = (str) => !str ? '' : String(str).trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();
    const dbTitles = new Set(rawTasks.map(t => normalizeTaskTitle(t.title || t['Issue / Task / Enhancement'] || t.task || t.description || '')).filter(Boolean));

    const localOnlyTasks = allLocalTasks
      .filter(t => {
        if (!t || t.id == null) return false;
        if (dbIds.has(String(t.id))) return false;
        const tKey = (t.key || t.task_key || '').trim().toLowerCase();
        if (tKey && dbKeys.has(tKey)) return false;
        const tTitle = normalizeTaskTitle(t.title || t['Issue / Task / Enhancement'] || t.task || t.description || '');
        if (tTitle && dbTitles.has(tTitle)) return false;
        return true;
      })
      .map(mergeTask);

    const fullTasks = dedupeById([...dbMerged, ...localOnlyTasks]);

    // ── Global & Shared KPIs ───────────────────────────────────────────
    // 1. Overdue: due date < today AND not in a done-like status
    const overdueTasks = fullTasks.filter(t => {
      const due = (t.dueDate && t.dueDate !== '—') 
        ? t.dueDate 
        : ((t.due_date && t.due_date !== '—') 
            ? t.due_date 
            : ((t['Completed'] && t['Completed'] !== '—') ? t['Completed'] : null));
      const d = parseDate(due);
      if (!d) return false;
      d.setHours(0, 0, 0, 0);
      const s = t.status || t['Status'];
      return d < today && !DONE.has(s);
    }).length;

    // 2. Escalated: High / Highest priority tasks or synonyms (urgent, critical, escalated)
    const escalatedTasks = fullTasks.filter(t => {
      if (t.is_escalated || t.escalated || t.isEscalated) return true;
      const p = t.priority || t['Priority'] || t.Priority || t.priority_level;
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
    }).length;

    // 3. In Review: exact Kanban column name 'In Review' or synonyms
    const inReviewTasks = fullTasks.filter(t => {
      const s = t.status || t['Status'];
      if (!s) return false;
      const norm = String(s).trim().toLowerCase().replace(/[_\s-]+/g, ' ');
      return norm === 'in review' || norm === 'in review / qa' || norm === 'qa' || norm === 'review';
    }).length;

    // ── Project-specific KPIs ─────────────────────────────────────────────
    let bugCount = 0, featureCount = 0, backlogSize = 0, unassignedCount = 0;
    let workloadMap = {};
    let activeBucketTotal = 0;
    let completedTasksCount = 0;

    if (overviewFilter !== 'all') {
      bugCount     = fullTasks.filter(t => (t.type === 'Bug' || t.Type === 'Bug')).length;
      featureCount = fullTasks.filter(t => (t.type && t.type !== 'Bug') || (t.Type && t.Type !== 'Bug')).length;
      
      // Backlog Size: considers tasks in the list backlog (sprintBacklogTasks) AND board backlog pool (boardBacklogTasks)
      const currentBoardBacklog = String(selectedWorkspace?.id) === String(overviewFilter)
        ? (boardBacklogTasks || [])
        : getSafeStorage(`pmpulse_boardBacklogTasks_${overviewFilter}`, []);
      const currentListBacklog = String(selectedWorkspace?.id) === String(overviewFilter)
        ? (sprintBacklogTasks || [])
        : getSafeStorage(`pmpulse_sprintBacklogTasks_${overviewFilter}`, []);

      const combinedBacklog = [...currentListBacklog];
      currentBoardBacklog.forEach(item => {
        const itemTitle = (item.title || item.task || item.taskName || item.description || item['Issue / Task / Enhancement'] || '').trim().toLowerCase();
        const isDuplicate = combinedBacklog.some(c => {
          if (c.id != null && item.id != null && String(c.id) === String(item.id)) return true;
          if (c.key && item.key && String(c.key).trim().toLowerCase() === String(item.key).trim().toLowerCase()) return true;
          const cTitle = (c.title || c.task || c.taskName || c.description || c['Issue / Task / Enhancement'] || '').trim().toLowerCase();
          return Boolean(cTitle && itemTitle && cTitle === itemTitle);
        });
        if (!isDuplicate) {
          combinedBacklog.push(item);
        }
      });
      backlogSize = combinedBacklog.length;

      // tasks completed-out-of-total-tasks: Taking reference of the Status column of the overall task list
      const activeSprintAndBacklog = [
        ...(listTasks || []),
        ...(boardTasks || []),
        ...(sprintBacklogTasks || []),
        ...(boardBacklogTasks || [])
      ];
      const normalizeTitleLocal = (str) => !str ? '' : String(str).trim().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').toLowerCase();

      (workspaceTasks || []).forEach(task => {
        const tTitle = normalizeTitleLocal(task['Issue / Task / Enhancement'] || task.title || task.description || '');
        const activeMatch = activeSprintAndBacklog.find(at => 
          (at.id && String(at.id) === String(task.id)) ||
          (at.key && task.key && at.key === task.key) ||
          (tTitle && normalizeTitleLocal(at.task || at.title || at.description || at.taskName || '') === tTitle)
        );
        const taskStatus = activeMatch?.status || activeMatch?.['Status'] || task['Status'] || task.status || 'To Do';
        const normStatus = String(taskStatus).trim().toLowerCase();
        if (normStatus === 'done' || normStatus === 'completed' || normStatus === 'closed' || normStatus === 'finished' || DONE.has(taskStatus)) {
          completedTasksCount++;
        }
      });

      // 6. Workload Distribution — scope to active+backlog localStorage buckets only.
      const activeBucketSeen = new Set();
      const activeBucketTasks = [];
      [...(listTasks || []), ...(boardTasks || []), ...(boardBacklogTasks || [])].forEach(t => {
        const key = String(t.id ?? t.key ?? Math.random());
        const s = t.status || t['Status'];
        if (!activeBucketSeen.has(key) && !DONE.has(s)) {
          activeBucketSeen.add(key);
          activeBucketTasks.push(t);
        }
      });

      activeBucketTotal = activeBucketTasks.length;
      unassignedCount = activeBucketTasks.filter(t => {
        const a = t.assignee || t['Responsible'] || t['Added by'];
        return !a || a === 'Unassigned';
      }).length;

      // Group by canonical user_id
      const userLookup = new Map();
      const allKnown = [
        ...(user ? [user] : []),
        ...(workspaceDirectory || []),
        ...(workspaceMembers || [])
      ];
      allKnown.forEach(u => {
        const uid = u.id || u.email;
        const name = u.full_name || u.name || u.username;
        if (name && uid) {
          const entry = { id: String(uid), name: String(name).trim() };
          userLookup.set(String(uid), entry);
          userLookup.set(String(name).toLowerCase().trim(), entry);
          const clean = String(name).replace(/\s*\(pm\)$/i, '').toLowerCase().trim();
          userLookup.set(clean, entry);
        }
      });

      const workloadGroup = new Map();
      activeBucketTasks.forEach(t => {
        const raw = t.assignee || t['Responsible'] || t['Added by'];
        if (!raw || raw === 'Unassigned') return;
        const clean = String(raw).replace(/\s*\(pm\)$/i, '').toLowerCase().trim();
        const matched = userLookup.get(clean) || userLookup.get(String(t.user_id)) || userLookup.get(String(t.assignee_id));
        const finalKey = matched ? matched.id : clean;
        const finalName = matched ? matched.name : raw;

        if (!workloadGroup.has(finalKey)) {
          workloadGroup.set(finalKey, { name: finalName, count: 1 });
        } else {
          workloadGroup.get(finalKey).count += 1;
        }
      });

      workloadGroup.forEach(({ name, count }) => {
        workloadMap[name] = count;
      });
    }

    return {
      overdueTasks, escalatedTasks, inReviewTasks,
      bugCount, featureCount, backlogSize, unassignedCount, workloadMap,
      totalTasks: activeBucketTotal || fullTasks.length || 1,
      totalProjectTasks: String(selectedWorkspace?.id) === String(overviewFilter) && (workspaceTasks || []).length > 0
        ? (workspaceTasks || []).length
        : (rawTasks.length || (workspaceTasks || []).length),
      docsCount: String(selectedWorkspace?.id) === String(overviewFilter)
        ? (workspaceDocs || []).length
        : (allWorkspacesDocs || []).filter(d => String(d.project_id || d.projectId || d.workspace_id) === String(overviewFilter)).length,
      completedTasksCount,
      tasksCompletedOutOfTotalTasks: `${completedTasksCount} / ${(workspaceTasks || []).length}`,
    };
  }, [overviewFilter, workspaceTasks, workspaceDocs, allWorkspacesTasks, allWorkspacesDocs, listTasks, boardTasks, sprintBacklogTasks, boardBacklogTasks, user, workspaceDirectory, workspaceMembers]);

  const dynamicAssignees = useMemo(() => {
    const pmName = user?.full_name || user?.name || currentUser?.fullName || currentUser?.name || 'Project Manager';
    const pmLabel = `${pmName} (PM)`;
    const teamMembers = (workspaceMembers || []).map(member => (typeof member === 'string' ? member : (member.name || member.full_name || member.username))).filter(Boolean);
    const uniqueTeam = Array.from(new Set(teamMembers)).filter(name => name !== pmName && name !== pmLabel);
    return ['Unassigned', pmLabel, ...uniqueTeam];
  }, [user, currentUser, workspaceMembers]);

  const groupMetaOpts = useMemo(() => ({
    dynamicAssignees,
    taskTypes,
    taskStatuses,
  }), [dynamicAssignees, taskTypes, taskStatuses]);

  const groupedActiveList = useMemo(
    () => groupTasksByField(filteredListTasks, activeListGroupBy, groupMetaOpts),
    [filteredListTasks, activeListGroupBy, groupMetaOpts]
  );
  const groupedBacklogList = useMemo(
    () => groupTasksByField(filteredSprintBacklogTasks, backlogListGroupBy, groupMetaOpts),
    [filteredSprintBacklogTasks, backlogListGroupBy, groupMetaOpts]
  );
  const groupedActiveBoard = useMemo(
    () => groupTasksByField(filteredBoardTasks, activeBoardGroupBy, { ...groupMetaOpts, includeEmptyAssignees: true }),
    [filteredBoardTasks, activeBoardGroupBy, groupMetaOpts]
  );
  const groupedBacklogBoard = useMemo(
    () => groupTasksByField(filteredBoardBacklogTasks, backlogBoardGroupBy, { ...groupMetaOpts, includeEmptyAssignees: true }),
    [filteredBoardBacklogTasks, backlogBoardGroupBy, groupMetaOpts]
  );

  const getGroupPrefill = (group) => {
    if (!group?.field) return null;
    if (group.field === 'assignee') return { assignee: group.value === 'Unassigned' ? '' : group.value };
    if (group.field === 'type') return { type: group.value };
    if (group.field === 'status') return { status: group.value };
    if (group.field === 'priority') return { priority: group.value };
    if (group.field === 'dueDate') return { dueDate: group.value === 'No Due Date' ? '' : group.value };
    return null;
  };

  const handleSaveDraftTask = async () => {
    if (!draftTask.title.trim()) {
      setDraftTask({ columnId: null, boardType: null, title: '', assignee: 'Unassigned', dueDate: '' });
      return;
    }

    const newKey = `VVM-${workspaceTasks.length + 1}`;
    const newId = Date.now();

    let newTask = {
      id: newId,
      key: newKey,
      task_key: newKey,
      taskName: draftTask.title,
      description: draftTask.title,
      title: draftTask.title,
      status: draftTask.columnId || 'To Do',
      assignee: draftTask.assignee || 'Unassigned',
      dueDate: draftTask.dueDate || '',
      due_date: draftTask.dueDate || '',
      priority: 'Medium',
      type: 'Task'
    };

    const todayDate = new Date().toLocaleDateString('en-GB');
    let newOverallEntry = {
      'Issue / Task / Enhancement': draftTask.title,
      'title': draftTask.title,
      'Status': draftTask.columnId || 'To Do',
      'status': draftTask.columnId || 'To Do',
      'Responsible': draftTask.assignee || 'Unassigned',
      'assignee': draftTask.assignee || 'Unassigned',
      'Completed': draftTask.dueDate || '',
      'dueDate': draftTask.dueDate || '',
      'due_date': draftTask.dueDate || '',
      'Priority': 'Medium',
      'priority': 'Medium',
      'Type': 'Task',
      'type': 'Task',
      'Added ': todayDate,
      'id': newId,
      'key': newKey,
      'task_key': newKey,
      'sprint_scope': draftTask.boardType === 'active' ? 'active' : 'backlog'
    };

    const matchedMember = (workspaceMembers || []).find(m => m.name === draftTask.assignee || m.full_name === draftTask.assignee || String(m.id) === String(draftTask.assignee))
      || ((draftTask.assignee === (user?.full_name || user?.name) || draftTask.assignee === `${user?.full_name || user?.name} (PM)`) ? user : null);
    if (matchedMember?.id) {
      newOverallEntry.assignee_id = matchedMember.id;
      newTask.assignee_id = matchedMember.id;
    }

    const wsId = selectedWorkspace?.id;

    // Reset Draft immediately
    setDraftTask({ columnId: null, boardType: null, title: '', assignee: 'Unassigned', dueDate: '' });

    // Persist directly to backend database
    if (wsId) {
      try {
        const data = await api.projects.createWorkspaceTask(wsId, newOverallEntry);
        if (data && data.task && data.task.id) {
          const realId = data.task.id;
          const realKey = data.task.task_key || data.task.key || newKey;
          newTask = { ...newTask, id: realId, serverId: realId, key: realKey, task_key: realKey, syncStatus: 'synced' };
          newOverallEntry = { ...newOverallEntry, id: realId, serverId: realId, key: realKey, task_key: realKey, syncStatus: 'synced' };
        }
      } catch (error) {
        console.error('Failed to persist board task to database:', error);
        newTask.syncStatus = 'failed';
        newOverallEntry.syncStatus = 'failed';
      }
    }

    if (draftTask.boardType === 'active') {
      setBoardTasks(prev => {
        const next = [...prev, newTask];
        try { if (wsId) window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
        return next;
      });
      window.dispatchEvent(new Event('pmpulse_boardTasks_updated'));
    } else {
      setBoardBacklogTasks(prev => {
        const next = [...prev, newTask];
        try { if (wsId) window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
        return next;
      });
      window.dispatchEvent(new Event('pmpulse_boardBacklogTasks_updated'));
    }

    setWorkspaceTasks(prev => {
      const next = [newOverallEntry, ...prev];
      try { if (wsId) window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
      return next;
    });
    window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));
  };

  const handleRetryTaskSync = (e, task) => {
    e?.stopPropagation();
    if (!selectedWorkspace?.id || !task) return;
    const wsId = selectedWorkspace.id;
    const targetId = task.serverId || task.id;
    if (typeof targetId === 'number' && targetId < 1000000000) {
      api.projects.updateWorkspaceTask(wsId, targetId, {
        status: task.status,
        title: getSprintTaskTitle(task),
        dueDate: task.dueDate,
        priority: task.priority,
        type: task.type,
        key: task.key || task.task_key,
        assignee: task.assignee,
        assignee_id: task.assignee_id
      }).then(res => {
        const updateSync = t => (t.id === task.id || (t.key && t.key === task.key)) ? { ...t, syncStatus: 'synced' } : t;
        setListTasks(prev => {
          const next = prev.map(updateSync);
          try { window.localStorage.setItem(`pmpulse_listTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
          return next;
        });
        setBoardTasks(prev => {
          const next = prev.map(updateSync);
          try { window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
          return next;
        });
        setBoardBacklogTasks(prev => {
          const next = prev.map(updateSync);
          try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
          return next;
        });
        setWorkspaceTasks(prev => {
          const next = prev.map(updateSync);
          try { window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
          return next;
        });
        window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));
      }).catch(err => console.error("Retry sync failed:", err));
    } else {
      const payload = {
        title: getSprintTaskTitle(task),
        status: task.status || 'To Do',
        assignee: task.assignee,
        assignee_id: task.assignee_id,
        dueDate: task.dueDate,
        priority: task.priority || 'Medium',
        type: task.type || 'Task',
        key: task.key || task.task_key
      };
      api.projects.createWorkspaceTask(wsId, payload)
        .then(res => {
          if (res?.task?.id) {
            const realId = res.task.id;
            const realKey = res.task.task_key || res.task.key || task.key;
            const updateSync = t => (t.id === task.id || (t.key && t.key === task.key)) ? { ...t, id: realId, serverId: realId, key: realKey, task_key: realKey, syncStatus: 'synced' } : t;
            setListTasks(prev => {
              const next = prev.map(updateSync);
              try { window.localStorage.setItem(`pmpulse_listTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
              return next;
            });
            setBoardTasks(prev => {
              const next = prev.map(updateSync);
              try { window.localStorage.setItem(`pmpulse_boardTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
              return next;
            });
            setBoardBacklogTasks(prev => {
              const next = prev.map(updateSync);
              try { window.localStorage.setItem(`pmpulse_boardBacklogTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
              return next;
            });
            setWorkspaceTasks(prev => {
              const next = prev.map(updateSync);
              try { window.localStorage.setItem(`pmpulse_workspaceTasks_${wsId}`, JSON.stringify(next)); } catch (e) {}
              return next;
            });
            window.dispatchEvent(new Event('pmpulse_workspaceTasks_updated'));
          }
        }).catch(err => console.error("Retry sync failed:", err));
    }
  };

  return (
    <div className="w-full min-w-0">
      {sidebarView === 'overview' && (
        <div className="overview-container space-y-8">
          
          {/* Overview Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 bg-transparent gap-4">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Performance Overview</h2>
            <button
              onClick={() => setSidebarView('workspace')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors shadow-sm self-start sm:self-auto"
              title="Back to Workspace"
            >
              <ArrowRight size={14} className="rotate-180 text-slate-400" />
              <span>Back to Workspace</span>
            </button>
          </div>


            {/* PROJECT SPECIFIC KPIs (Render if a specific project is selected) */}
            {overviewFilter && overviewFilter !== 'all' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
                {/* 1. Bug-to-Feature Ratio */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start mb-4">
                    <div><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Bug-to-Feature Ratio</p>
                    <h3 className="text-2xl font-bold text-slate-900 dark:text-white">{kpiData.bugCount} <span className="text-sm text-slate-500 font-normal">vs {kpiData.featureCount}</span></h3></div>
                    <div className="p-2 bg-purple-500/10 rounded-lg text-purple-500"><Bug size={20} /></div>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-900 rounded-full h-1.5"><div className="bg-purple-500 h-1.5 rounded-full" style={{ width: `${(kpiData.bugCount / (kpiData.bugCount + kpiData.featureCount || 1)) * 100}%` }}></div></div>
                </div>

                {/* 2. Overdue Tasks */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Overdue Tasks</p><div className="p-2 bg-red-500/10 rounded-lg text-red-500"><Clock size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-red-500 mt-2">{kpiData.overdueTasks}</h3>
                </div>

                {/* 3. Escalated Tasks */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Escalated (Highest)</p><div className="p-2 bg-orange-500/10 rounded-lg text-orange-500"><AlertTriangle size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-orange-500 mt-2">{kpiData.escalatedTasks}</h3>
                </div>

                {/* 4. In Review */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">In Review / QA</p><div className="p-2 bg-blue-500/10 rounded-lg text-blue-500"><SearchCheck size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-blue-500 mt-2">{kpiData.inReviewTasks}</h3>
                </div>

                {/* 5. Backlog Size */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Backlog Size</p><div className="p-2 bg-slate-100 dark:bg-slate-600/20 rounded-lg text-slate-500 dark:text-slate-400"><LayoutList size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-slate-900 dark:text-white mt-2">{kpiData.backlogSize}</h3>
                </div>

                {/* 5b. Total Tasks — same source as the Overall/List view for this project */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Total Tasks</p><div className="p-2 bg-yellow-500/10 rounded-lg text-yellow-500"><Target size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-slate-900 dark:text-white mt-2">{kpiData.totalProjectTasks}</h3>
                  <p className="text-xs text-slate-500 mt-1">across all sprint &amp; backlog</p>
                </div>

                {/* 6. Workload Distribution */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm col-span-1 md:col-span-2 xl:col-span-2">
                  <div className="flex justify-between items-start mb-3">
                    <div><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Workload Distribution</p><h3 className="text-2xl font-bold text-slate-900 dark:text-white">{kpiData.unassignedCount} <span className="text-sm text-slate-500 font-normal">unassigned tasks</span></h3></div>
                    <div className="p-2 bg-green-500/10 rounded-lg text-green-500"><Users size={20} /></div>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-900 rounded-full h-1.5 mb-1"><div className="bg-yellow-500 h-1.5 rounded-full transition-all" style={{ width: `${(kpiData.unassignedCount / kpiData.totalTasks) * 100}%` }}></div></div>
                  <p className="text-xs text-slate-500 mb-3">{Math.round((kpiData.unassignedCount / kpiData.totalTasks) * 100)}% unassigned</p>
                  {Object.keys(kpiData.workloadMap || {}).length > 0 && (
                    <div className="space-y-1.5">
                      {Object.entries(kpiData.workloadMap).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => (
                        <div key={name} className="flex items-center gap-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-400 truncate w-28 shrink-0">{name}</span>
                          <div className="flex-1 bg-slate-100 dark:bg-slate-900 rounded-full h-1.5"><div className="bg-yellow-500/60 h-1.5 rounded-full transition-all" style={{ width: `${(count / kpiData.totalTasks) * 100}%` }}></div></div>
                          <span className="text-slate-500 w-5 text-right shrink-0">{count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 7. Active Documentation */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start"><p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Active Docs</p><div className="p-2 bg-yellow-500/10 rounded-lg text-yellow-500"><FileText size={20} /></div></div>
                  <h3 className="text-3xl font-bold text-slate-900 dark:text-white mt-2">{kpiData.docsCount}</h3>
                </div>

                {/* 8. tasks completed-out-of-total-tasks */}
                <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-5 shadow-sm">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">tasks completed-out-of-total-tasks</p>
                      <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                        {kpiData.completedTasksCount} <span className="text-sm text-slate-500 font-normal">/ {kpiData.totalProjectTasks}</span>
                      </h3>
                    </div>
                    <div className="p-2 bg-emerald-500/10 rounded-lg text-emerald-500"><CheckCircle2 size={20} /></div>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-900 rounded-full h-1.5">
                    <div 
                      className="bg-emerald-500 h-1.5 rounded-full transition-all" 
                      style={{ width: `${kpiData.totalProjectTasks > 0 ? (kpiData.completedTasksCount / kpiData.totalProjectTasks) * 100 : 0}%` }}
                    ></div>
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    {kpiData.completedTasksCount} out of {kpiData.totalProjectTasks} tasks completed
                  </p>
                </div>
              </div>
            )}

          </div>
        )}

        {sidebarView === 'workspace' && (
          <div className="workspace-container w-full min-w-0 max-w-full box-border">
            <div className="flex flex-col items-start gap-1 mb-8">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Spaces
              </span>
              <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
                <Layout className="w-6 h-6 text-yellow-500" />
                {selectedWorkspace?.title || selectedWorkspace?.name || 'No Workspace Selected'}
                {selectedWorkspace && (
                  <div className="ml-4 flex items-center gap-2">
                    {/* Action Kebab Menu Toggle Button */}
                    <button
                      type="button"
                      onClick={() => setIsWorkspaceActionsOpen(prev => !prev)}
                      className={`flex items-center justify-center w-8 h-8 rounded-md border transition-all duration-300 shadow-sm cursor-pointer ${
                        isWorkspaceActionsOpen
                          ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-600 dark:text-yellow-400'
                          : 'bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                      title={isWorkspaceActionsOpen ? "Collapse workspace actions" : "Expand workspace actions"}
                      aria-label="Workspace Actions Menu"
                    >
                      <MoreHorizontal
                        size={18}
                        className="transition-transform duration-300 ease-out"
                        style={{
                          transform: isWorkspaceActionsOpen ? 'rotate(0deg)' : 'rotate(90deg)',
                        }}
                      />
                    </button>

                    {/* Sliding Action Buttons Container */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        maxWidth: isWorkspaceActionsOpen ? '850px' : '0px',
                        opacity: isWorkspaceActionsOpen ? 1 : 0,
                        transform: isWorkspaceActionsOpen ? 'translateX(0)' : 'translateX(-8px)',
                        overflow: 'hidden',
                        transition: 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
                        whiteSpace: 'nowrap',
                        pointerEvents: isWorkspaceActionsOpen ? 'auto' : 'none',
                      }}
                    >
                      <button
                        onClick={openAddMemberModal}
                        className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-slate-200 dark:border-slate-700 shrink-0"
                      >
                        <Users size={16} />
                        + Members
                      </button>
                      <button
                        onClick={openCheckMembersModal}
                        className="flex items-center gap-2 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
                      >
                        <UserCheck size={16} />
                        Check members
                      </button>
                      {(user?.user_type === 'pm' || currentUser?.user_type === 'pm') && (
                        <>
                          <button
                            onClick={() => {
                              if (typeof setSelectedProject === 'function') setSelectedProject(selectedWorkspace);
                              if (typeof setCurrentView === 'function') setCurrentView('matrix');
                              if (typeof onNavigateTab === 'function' && selectedWorkspace?.id) onNavigateTab('calendar_matrix', selectedWorkspace.id);
                            }}
                            className="flex items-center gap-2 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
                            title="Open Calendar Matrix for this Project"
                          >
                            <Grid2x2 size={16} className="text-yellow-500" />
                            <span>Matrix</span>
                            <ArrowRight size={14} className="text-slate-400" />
                          </button>
                          <button
                            onClick={() => {
                              if (selectedWorkspace?.id) {
                                setOverviewFilter(selectedWorkspace.id);
                              }
                              setSidebarView('overview');
                              if (typeof onNavigateTab === 'function' && selectedWorkspace?.id) {
                                onNavigateTab('dashboard', selectedWorkspace.id, 'overview');
                              }
                            }}
                            className="flex items-center gap-2 bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 px-3 py-1.5 rounded-md text-sm font-medium transition-colors border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
                            title="Open Performance Overview & Summary for this Project"
                          >
                            <TrendingUp size={16} className="text-yellow-500" />
                            <span>Summary</span>
                            <ArrowRight size={14} className="text-slate-400" />
                          </button>
                          <button
                            onClick={handleOpenExecutiveDeck}
                            className="flex items-center gap-2 bg-gradient-to-r from-yellow-500/10 to-amber-500/15 hover:from-yellow-500/20 hover:to-amber-500/25 dark:from-yellow-500/15 dark:to-amber-500/20 text-yellow-700 dark:text-yellow-400 px-3 py-1.5 rounded-md text-sm font-bold transition-all border border-yellow-500/40 dark:border-yellow-500/50 shadow-sm hover:shadow shrink-0"
                            title="Generate Boardroom-Ready One-Click Executive Sprint Report (PDF / Slide Deck)"
                          >
                            <FileText size={16} className="text-yellow-600 dark:text-yellow-400" />
                            <span>Executive Deck</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </h1>
      </div>

      {selectedWorkspace && (
        <>
          {/* Sub-Navigation Addition */}
          <div className="border-b border-slate-200 dark:border-slate-800 mb-6 flex items-center gap-6">
            <button
              onClick={() => setActiveView('overall')}
              className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
                activeView === 'overall'
                  ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'
              }`}
            >
              Overall Tasks
            </button>
            <button
              onClick={() => setActiveView('list')}
              className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
                activeView === 'list'
                  ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'
              }`}
            >
              List
            </button>
            <button
              onClick={() => setActiveView('board')}
              className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
                activeView === 'board'
                  ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'
              }`}
            >
              Board
            </button>
            <button 
              onClick={() => setActiveView('docs')} 
              className={`pb-2 px-1 text-sm font-medium transition-colors border-b-2 ${activeView === 'docs' ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500' : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'}`}
            >
              Docs
            </button>
            <button
              onClick={handleOpenSprintHistory}
              className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
                activeView === 'sprint_history'
                  ? 'border-yellow-500 text-yellow-600 dark:text-yellow-500'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'
              }`}
            >
              Sprint History
            </button>
          </div>

          {/* Shared Active Sprint Banner across List & Board views */}
          {(activeView === 'list' || activeView === 'board') && (
            <ActiveSprintBanner
              sprintConfig={sprintConfig}
              activeTasks={[...listTasks, ...boardTasks]}
              currentUser={currentUser || user}
              projectLogs={myProjectLogs}
              logsLoading={myProjectLogsLoading}
              onOpenDailyLogs={
                typeof onNavigateTab === 'function' && selectedWorkspace?.id
                  ? () => onNavigateTab('pm_daily_logs', selectedWorkspace.id)
                  : undefined
              }
              onOpenSprintHistory={handleOpenSprintHistory}
              onCompleteSprint={handleCompleteActiveSprint}
              onConfigureSprint={() => setIsSprintSetupOpen(true)}
              canManageSprint
            />
          )}

          {/* The 'OverallTasks' Render Block */}
          {activeView === 'overall' && (
            <div className="space-y-6">

              {/* Overall Tasks KPI Filter Cards (below the secondary header and above the imported tasks table) */}
              {workspaceTasks.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* 1. Unassigned tasks KPI */}
                  <div 
                    onClick={() => setOverallFilter(prev => prev === 'unassigned' ? null : 'unassigned')}
                    className={`relative p-5 rounded-xl border transition-all cursor-pointer shadow-sm select-none ${
                      overallFilter === 'unassigned'
                        ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-500 dark:border-amber-500 ring-2 ring-amber-500/20'
                        : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Unassigned tasks</p>
                        <h3 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                          {overallKpis.unassignedCount}
                          <span className="text-xs font-normal text-slate-400 dark:text-slate-500 ml-2">
                            of {overallKpis.totalCount} total
                          </span>
                        </h3>
                      </div>
                      <div className="p-2.5 bg-amber-500/10 rounded-lg text-amber-500">
                        <Users size={20} />
                      </div>
                    </div>

                    <div className="flex justify-between items-center mt-3 pt-2 border-t border-slate-100 dark:border-slate-700/30 min-h-[32px]">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {overallFilter === 'unassigned' ? 'Showing only unassigned tasks' : 'Click to filter unassigned tasks'}
                      </span>
                      {overallFilter === 'unassigned' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverallFilter(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-800/40 transition-colors shadow-sm cursor-pointer"
                          title="Remove filter to view all overall tasks"
                        >
                          <X size={12} />
                          <span>Remove filter</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 2. Undated tasks KPI */}
                  <div 
                    onClick={() => setOverallFilter(prev => prev === 'undated' ? null : 'undated')}
                    className={`relative p-5 rounded-xl border transition-all cursor-pointer shadow-sm select-none ${
                      overallFilter === 'undated'
                        ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-500 dark:border-blue-500 ring-2 ring-blue-500/20'
                        : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">Undated tasks</p>
                        <h3 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                          {overallKpis.undatedCount}
                          <span className="text-xs font-normal text-slate-400 dark:text-slate-500 ml-2">
                            of {overallKpis.totalCount} total
                          </span>
                        </h3>
                      </div>
                      <div className="p-2.5 bg-blue-500/10 rounded-lg text-blue-500">
                        <Calendar size={20} />
                      </div>
                    </div>

                    <div className="flex justify-between items-center mt-3 pt-2 border-t border-slate-100 dark:border-slate-700/30 min-h-[32px]">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {overallFilter === 'undated' ? 'Showing only undated tasks' : 'Click to filter undated tasks'}
                      </span>
                      {overallFilter === 'undated' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverallFilter(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-800/40 transition-colors shadow-sm cursor-pointer"
                          title="Remove filter to view all overall tasks"
                        >
                          <X size={12} />
                          <span>Remove filter</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 3. Priority tasks KPI (in succession of Undated tasks) */}
                  <div 
                    onClick={() => {
                      if (overallPriorityFilter !== 'all') {
                        setOverallPriorityFilter('all');
                      }
                    }}
                    className={`relative p-5 rounded-xl border transition-all cursor-pointer shadow-sm select-none ${
                      overallPriorityFilter !== 'all'
                        ? 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-500 dark:border-indigo-500 ring-2 ring-indigo-500/20'
                        : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mb-1">
                          {priorityKpiMeta.title}
                        </p>
                        <h3 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                          {priorityKpiCount}
                          <span className="text-xs font-normal text-slate-400 dark:text-slate-500 ml-2">
                            of {overallKpis.totalCount} total
                          </span>
                        </h3>
                      </div>
                      <div className="p-2.5 bg-indigo-500/10 rounded-lg text-indigo-500">
                        <Target size={20} />
                      </div>
                    </div>

                    <div className="flex justify-between items-center mt-3 pt-2 border-t border-slate-100 dark:border-slate-700/30 min-h-[32px]">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {overallPriorityFilter !== 'all' 
                          ? `Showing only ${priorityKpiMeta.filterLabel.toLowerCase()} priority tasks` 
                          : 'Select a priority below to filter'}
                      </span>
                      {overallPriorityFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverallPriorityFilter('all');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-800/40 transition-colors shadow-sm cursor-pointer"
                          title="Remove priority filter to view all priorities"
                        >
                          <X size={12} />
                          <span>Remove filter</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Priority Filter Bar (below the KPIs and above the imported tasks table container) */}
              {workspaceTasks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1.5 text-slate-400 dark:text-slate-400 select-none mr-1">
                    <Filter size={14} className="text-slate-400 dark:text-slate-400" />
                    <span className="text-xs font-bold tracking-wider uppercase">PRIORITY:</span>
                  </div>
                  {OVERALL_PRIORITY_OPTIONS.map((opt) => {
                    const isActive = overallPriorityFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOverallPriorityFilter(prev => prev === opt.id ? 'all' : opt.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm transition-all duration-150 rounded-xl cursor-pointer select-none ${
                          isActive
                            ? 'bg-[#6366f1] text-white font-bold shadow-sm border border-[#6366f1]'
                            : 'bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 font-medium'
                        }`}
                      >
                        {opt.icon && <span>{opt.icon}</span>}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* The Imported Tasks Container */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
                
                {/* File Input Integration */}
                <input 
                  type="file" 
                  accept=".xlsx" 
                  className="hidden" 
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                />

                {/* Upload Warning Alert Banner */}
                {uploadWarning && (
                  <div className="mb-6 p-4 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-950/50 dark:via-amber-900/20 dark:to-transparent backdrop-blur-sm shadow-md transition-all">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="space-y-2 min-w-0">
                          <div>
                            <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200 tracking-tight flex items-center gap-2">
                              Upload Warning — Column Format Required
                            </h4>
                            <p className="text-xs text-amber-800/90 dark:text-amber-300/90 mt-1 leading-relaxed">
                              Files to be imported here, must be assembled in the tabular format with columns: <span className="font-semibold text-amber-950 dark:text-amber-100">&quot;Task Name&quot;, &quot;Status&quot;, &quot;Assignee&quot;, &quot;Due Date&quot;, &quot;Priority&quot;, &quot;Added On&quot;</span> for the ease of importing.
                            </p>
                          </div>

                          {/* Missing Columns Badges */}
                          {uploadWarning.missingColumns && uploadWarning.missingColumns.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider mr-1">Missing column(s):</span>
                              {uploadWarning.missingColumns.map((col, idx) => (
                                <span 
                                  key={idx} 
                                  className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11.5px] font-semibold bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-300/80 dark:border-red-800/60 shadow-xs"
                                >
                                  ✕ {col}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Data requirement note callout */}
                          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/10 dark:bg-amber-400/10 border-l-2 border-amber-500 text-xs text-amber-900 dark:text-amber-200/95 font-medium leading-relaxed">
                            <span className="text-amber-600 dark:text-amber-400 font-bold shrink-0">ℹ️ Note:</span>
                            <span>{uploadWarning.note || "It is not necessary that the columns must be filled with data, just the file to be imported must have the columns specified."}</span>
                          </div>
                        </div>
                      </div>

                      <button 
                        type="button" 
                        onClick={() => setUploadWarning(null)} 
                        className="p-1 rounded-md text-amber-700 dark:text-amber-400 hover:text-amber-950 dark:hover:text-amber-100 hover:bg-amber-500/20 transition-colors shrink-0"
                        title="Dismiss warning"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                )}

                {/* Condition A (No Data) */}
                {workspaceTasks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Inbox className="w-12 h-12 text-slate-300 dark:text-slate-600 mb-4" />
                    <p className="text-slate-500 dark:text-slate-400 mb-4">
                      No overall tasks available for this workspace
                    </p>
                    <div className="max-w-xl mx-auto mb-6 px-4 py-3 bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/40 rounded-lg text-blue-900 dark:text-blue-200 text-xs sm:text-sm text-center leading-relaxed shadow-sm">
                      <p className="font-medium mb-1">
                        Files to be imported here, must be assembled in the tabular format with columns &quot;Task Name&quot;, &quot;Status&quot;, &quot;Assignee&quot;, &quot;Due Date&quot;, &quot;Priority&quot;, &quot;Added On&quot; for the ease of importing
                      </p>
                      <p className="text-[11.5px] opacity-85 text-blue-800/90 dark:text-blue-300/80 font-normal">
                        (Note: It is not necessary that the columns must be filled with data, just the file to be imported must have the columns specified)
                      </p>
                    </div>
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      className="flex items-center gap-2 px-4 py-2 bg-yellow-500 hover:bg-yellow-600 text-white font-medium rounded-md transition-colors disabled:opacity-50"
                    >
                      {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      Import data
                    </button>
                  </div>
                ) : (
                  /* Condition B (Data Exists) */
                  <div>
                    <div className="flex justify-between items-center mb-4">
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Imported Tasks</h3>
                      <div className="flex flex-col items-end gap-1.5">
                        <span className="text-[11px] font-medium italic text-red-500/90 dark:text-red-400/90 tracking-wide">
                          *Clicking the Button Deletes Entire Imported Data*
                        </span>
                        <div className="flex items-center gap-3">
                          <button 
                            onClick={handleRemoveData}
                            className="px-3 py-1.5 text-sm font-medium rounded-md text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-800/30 transition-colors flex items-center gap-2"
                          >
                            <Trash2 className="w-4 h-4" />
                            Remove Imported Data
                          </button>
                          <button 
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                            className="flex items-center gap-2 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                          >
                            {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                            Import More
                          </button>
                        </div>
                      </div>
                    </div>

                  <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3 font-medium">Task Name</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium">Assignee</th>
                          <th className="px-4 py-3 font-medium">Due Date</th>
                          <th className="px-4 py-3 font-medium">Priority</th>
                          <th className="px-4 py-3 font-medium">Added On</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {displayedWorkspaceTasks.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                              No {overallFilter === 'unassigned' ? 'unassigned ' : overallFilter === 'undated' ? 'undated ' : ''}{overallPriorityFilter !== 'all' ? `${OVERALL_PRIORITY_OPTIONS.find(o => o.id === overallPriorityFilter)?.label || overallPriorityFilter} ` : ''}tasks found in overall tasks.
                              {(overallFilter || overallPriorityFilter !== 'all') && (
                                <button
                                  type="button"
                                  onClick={() => { setOverallFilter(null); setOverallPriorityFilter('all'); }}
                                  className="ml-2 text-yellow-500 hover:text-yellow-600 dark:text-yellow-400 font-medium underline cursor-pointer"
                                >
                                  View all tasks
                                </button>
                              )}
                            </td>
                          </tr>
                        ) : (
                          displayedWorkspaceTasks.map((task, idx) => {
                            const { displayAssignee, displayStatus, displayDueDate, displayPriority } = getResolvedTaskDetails(task);

                            return (
                              <tr 
                                key={task.id || idx} 
                                onClick={() => {
                                  if (isMultiSelectMode) {
                                    setSelectedTasks(prev => prev.some(t => t === task) ? prev.filter(t => t !== task) : [...prev, task]);
                                  } else if (['done', 'completed', 'complete'].includes(String(displayStatus || '').trim().toLowerCase())) {
                                    setCompletedTaskConfirmTarget({ task, displayStatus });
                                  } else {
                                    setActionModalTasks([task]);
                                  }
                                }}
                                className={`border-b border-slate-200 dark:border-slate-800 cursor-pointer transition-colors ${getPrioritySurfaceClasses(displayPriority, displayDueDate, displayStatus, 'row', selectedTasks.some(t => t === task), { highlightDone: true })}`}
                              >
                                <td className="px-4 py-3 text-slate-900 dark:text-white">{task['Issue / Task / Enhancement'] || 'Untitled Task'}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{displayStatus}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{displayAssignee}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{displayDueDate}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                                  <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded-md text-xs">{displayPriority}</span>
                                </td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{task['Added '] || '—'}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  
                  {isMultiSelectMode && selectedTasks.length > 0 && ( <div className="mt-4 flex items-center justify-between bg-slate-100 dark:bg-slate-800 p-3 rounded-lg border border-slate-200 dark:border-slate-700"><span className="text-sm font-medium text-slate-700 dark:text-slate-300">{selectedTasks.length} tasks selected</span><div className="flex gap-2"><button onClick={() => { setIsMultiSelectMode(false); setSelectedTasks([]); setPullOrigin(null); }} className="px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md">Cancel</button><button onClick={() => pullOrigin ? setIsPullConfirmModalOpen(true) : setActionModalTasks(selectedTasks)} className="px-3 py-1.5 text-sm font-medium text-slate-900 bg-yellow-500 hover:bg-yellow-600 rounded-md shadow-sm">Proceed</button></div></div> )}

                  <div className="flex justify-between items-center p-3 border-t border-slate-200 dark:border-slate-800 mt-auto">
                    <button 
                      onClick={() => setIsAddTaskModalOpen(true)}
                      className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 rounded-md transition-colors"
                    >
                      <Plus size={16} /> Create
                    </button>
                  </div>

                </div>
              )}
            </div>
          </div>
        )}

          {/* The 'List' Render Block */}
          {activeView === 'list' && (
            <>
              <TodaysPriorityStrip
                isOpen={mySprintFocus}
                focusedTasks={mySprintFocusTasksAll}
                onClearFocus={() => setMySprintFocus(false)}
              />
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm flex flex-col min-h-[400px]">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3">
                  <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Active tasks</h2>

                  {/* Filter & Group Toolbar (Jira-style) */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setMySprintFocus(prev => !prev)}
                      aria-pressed={mySprintFocus}
                      title="Filter strictly to active sprint tasks assigned to you, pinning tasks due today or within 48 hours"
                      className={`border rounded-md px-3 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                        mySprintFocus
                          ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500 shadow-sm'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <Target className={`w-4 h-4 ${mySprintFocus ? 'text-amber-600 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'}`} />
                      <span>My Sprint Focus</span>
                      {mySprintUrgentCount > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                          {mySprintUrgentCount} &le;48h
                        </span>
                      ) : mySprintFocusTasksAll.length > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                          {mySprintFocusTasksAll.length}
                        </span>
                      ) : null}
                    </button>
                    <div className="relative">
                      <button
                        ref={activeListFilterBtnRef}
                        type="button"
                        onClick={() => setIsActiveListFilterOpen(prev => !prev)}
                        className={`border rounded-md px-3.5 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                          isActiveListFilterOpen || activeListFilterCount > 0
                            ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-500 shadow-sm'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                        title={isActiveListFilterOpen ? "Close filters" : "Open filter panel"}
                      >
                        <ListFilter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                        <span>Filter</span>
                        {activeListFilterCount > 0 && (
                          <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center -mr-0.5">
                            {activeListFilterCount}
                          </span>
                        )}
                      </button>

                      <TaskFilterPanel
                        isOpen={isActiveListFilterOpen}
                        onClose={() => setIsActiveListFilterOpen(false)}
                        filters={activeListFilters}
                        onChange={setActiveListFilters}
                        buttonRef={activeListFilterBtnRef}
                        taskTypes={taskTypes}
                        taskStatuses={taskStatuses}
                        onAddType={handleAddCustomType}
                        onAddStatus={handleAddCustomStatus}
                        dynamicAssignees={dynamicAssignees}
                      />
                    </div>
                    <TaskGroupButton
                      value={activeListGroupBy}
                      onChange={setActiveListGroupBy}
                      fields={LIST_GROUP_FIELDS}
                    />
                  </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Key</th>
                      <th className="px-4 py-3 font-medium">Task</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Assignee</th>
                      <th className="px-4 py-3 font-medium">Due Date</th>
                      <th className="px-4 py-3 font-medium">Priority</th>
                      <th className="px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredListTasks.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                          {listTasks.length === 0 
                            ? 'There are no active tasks in this sprint.' 
                            : 'No active tasks match the current filter criteria.'}
                        </td>
                      </tr>
                    ) : (() => {
                      const renderActiveListRow = (task) => (
                        <tr key={task.id || task.key} className={`transition-colors group ${getPrioritySurfaceClasses(task.priority, task.dueDate || task.due_date, task.status, 'row')} ${editingTaskId === task.id ? 'editing-active' : ''}`}>
                          
                          {/* Type: Dynamic Dropdown */}
                          <td className="px-2 py-2">
                            {editingTaskId === task.id ? (
                              <select 
                                value={task.type || 'Task'} 
                                onChange={(e) => handleInlineUpdate(task.id, 'type', e.target.value)}
                                className="bg-transparent border-none text-slate-700 dark:text-slate-300 font-medium text-sm py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:ring-2 focus:ring-yellow-500 cursor-pointer appearance-none outline-none"
                              >
                                {taskTypes.map(t => <option key={t} value={t} className="bg-white dark:bg-slate-800">{t}</option>)}
                                <option value="+ Type" className="bg-white dark:bg-slate-800 font-bold text-yellow-600">+ Add Type...</option>
                              </select>
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300 font-medium text-sm py-1 px-2">{task.type || 'Task'}</span>
                            )}
                          </td>
                          
                          {/* Key (Read Only) */}
                          <td className="px-4 py-3 text-blue-600 dark:text-blue-400 text-sm">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{task.key}</span>
                              {task.syncStatus === 'failed' && (
                                <span 
                                  onClick={(e) => handleRetryTaskSync(e, task)}
                                  title="Not saved to database — click to retry" 
                                  className="inline-flex items-center text-amber-500 hover:text-amber-600 dark:text-amber-400 cursor-pointer shrink-0"
                                >
                                  <AlertTriangle size={13} />
                                </span>
                              )}
                            </span>
                          </td>
                          
                          {/* Task / Title: Text Input */}
                          <td className="px-2 py-2 w-full max-w-md">
                            {editingTaskId === task.id ? (
                              <input 
                                type="text" 
                                value={getSprintTaskTitle(task)} 
                                onChange={(e) => handleInlineUpdate(task.id, 'title', e.target.value)}
                                className="w-full bg-transparent border-none text-slate-700 dark:text-slate-300 text-sm py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-yellow-500 outline-none truncate"
                              />
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300 text-sm py-1 px-2 truncate block max-w-md" title={getSprintTaskTitle(task) || undefined}>
                                {getSprintTaskTitle(task) || '—'}
                              </span>
                            )}
                          </td>
                          
                          {/* Status: Dynamic Dropdown */}
                          <td className="px-2 py-2 whitespace-nowrap">
                            {editingTaskId === task.id ? (
                              <select 
                                value={task.status || 'To Do'} 
                                onChange={(e) => handleInlineUpdate(task.id, 'status', e.target.value)}
                                className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-none text-xs py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:ring-2 focus:ring-yellow-500 cursor-pointer appearance-none outline-none font-medium"
                              >
                                {taskStatuses.map(s => <option key={s} value={s} className="bg-white dark:bg-slate-800">{s}</option>)}
                                <option value="+ State" className="bg-white dark:bg-slate-800 font-bold text-yellow-600">+ Add State...</option>
                              </select>
                            ) : (
                              <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded text-xs font-medium">{task.status || 'To Do'}</span>
                            )}
                          </td>
                          
                          {/* Assignee: Directory Dropdown */}
                          <td className="px-2 py-2 whitespace-nowrap">
                            {editingTaskId === task.id ? (
                              <select 
                                value={task.assignee || 'Unassigned'} 
                                onChange={(e) => handleInlineUpdate(task.id, 'assignee', e.target.value)}
                                className="bg-transparent border-none text-slate-600 dark:text-slate-400 text-sm py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:ring-2 focus:ring-yellow-500 cursor-pointer appearance-none outline-none"
                              >
                                <option value="Unassigned" className="bg-white dark:bg-slate-800 text-slate-400 italic">Unassigned</option>
                                {user && <option value={user.full_name || user.name} className="bg-white dark:bg-slate-800 font-medium text-yellow-600">{user.full_name || user.name} (PM)</option>}
                                {workspaceMembers.map(member => (
                                  <option key={member.id} value={member.name} className="bg-white dark:bg-slate-800">{member.name}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400 text-sm py-1 px-2">{task.assignee || 'Unassigned'}</span>
                            )}
                          </td>
                          
                          {/* Due Date: Date Input */}
                          <td className="px-2 py-2 whitespace-nowrap">
                            {editingTaskId === task.id ? (
                              <input 
                                type="date" 
                                value={task.dueDate || ''} 
                                onChange={(e) => handleInlineUpdate(task.id, 'dueDate', e.target.value)}
                                className="bg-transparent border-none text-slate-600 dark:text-slate-400 text-sm py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:ring-2 focus:ring-yellow-500 cursor-pointer outline-none"
                              />
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400 text-sm py-1 px-2">{task.dueDate || '—'}</span>
                            )}
                          </td>
                          
                          {/* Priority: Static Dropdown */}
                          <td className="px-2 py-2 whitespace-nowrap">
                            {editingTaskId === task.id ? (
                              <select 
                                value={task.priority || 'Medium'} 
                                onChange={(e) => handleInlineUpdate(task.id, 'priority', e.target.value)}
                                className="bg-transparent border-none text-slate-600 dark:text-slate-400 text-sm py-1 px-2 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:ring-2 focus:ring-yellow-500 cursor-pointer appearance-none outline-none"
                              >
                                <option value="Highest" className="bg-white dark:bg-slate-800">Highest</option>
                                <option value="High" className="bg-white dark:bg-slate-800">High</option>
                                <option value="Medium" className="bg-white dark:bg-slate-800">Medium</option>
                                <option value="Low" className="bg-white dark:bg-slate-800">Low</option>
                                <option value="Lowest" className="bg-white dark:bg-slate-800">Lowest</option>
                              </select>
                            ) : (
                              <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded text-xs">{task.priority || 'Medium'}</span>
                            )}
                          </td>

                          {/* Actions: Three-dots Menu */}
                          <td className="px-4 py-3 text-right relative action-menu-container">
                            <button
                              onClick={(e) => handleToggleActionMenu(e, task.id)}
                              className="p-1 text-slate-400 hover:text-white hover:bg-slate-700 rounded transition-colors"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                            {activeDropdownId === task.id && (
                              <div className="absolute right-8 top-8 w-32 bg-slate-800 border border-slate-700 rounded-md shadow-xl z-50 overflow-hidden text-left">
                                <button
                                  onClick={(e) => handleEnableEdit(e, task.id)}
                                  className="w-full px-4 py-2 text-sm text-slate-300 hover:bg-slate-700 flex items-center gap-2"
                                >
                                  <Edit2 size={14} /> Edit
                                </button>
                                <button
                                  onClick={(e) => handleDeleteTask(e, task.id)}
                                  className="w-full px-4 py-2 text-sm text-red-400 hover:bg-slate-700 flex items-center gap-2"
                                >
                                  <Trash2 size={14} /> Delete
                                </button>
                              </div>
                            )}
                          </td>
                          
                        </tr>
                      );
                      return activeListGroupBy ? (
                        <TaskGroupedTableBody
                          groups={groupedActiveList}
                          colSpan={8}
                          collapsedMap={collapsedGroups}
                          onToggleGroup={toggleGroupCollapse}
                          renderTaskRow={renderActiveListRow}
                          onCreateInGroup={(group) => handleInitiateTaskCreation('list', group.field === 'status' ? group.value : 'To Do', getGroupPrefill(group))}
                        />
                      ) : filteredListTasks.map(renderActiveListRow);
                    })()}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center p-3 border-t border-slate-200 dark:border-slate-800 mt-auto">
                <button 
                  onClick={() => handleInitiateTaskCreation('list', 'To Do')} 
                  className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 rounded-md transition-colors"
                >
                  <Plus size={16} /> Create
                </button>
              </div>
            </div>

            {/* Sprint Rollover Backlog Table */}
            <div className="mt-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm flex flex-col min-h-[300px]">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Backlog tasks from previous sprints</h2>

                {/* Filter & Group Toolbar */}
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <button
                      ref={backlogListFilterBtnRef}
                      type="button"
                      onClick={() => setIsBacklogListFilterOpen(prev => !prev)}
                      className={`border rounded-md px-3.5 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                        isBacklogListFilterOpen || backlogListFilterCount > 0
                          ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-500 shadow-sm'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                      title={isBacklogListFilterOpen ? "Close filters" : "Open filter panel"}
                    >
                      <ListFilter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                      <span>Filter</span>
                      {backlogListFilterCount > 0 && (
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center -mr-0.5">
                          {backlogListFilterCount}
                        </span>
                      )}
                    </button>

                    <TaskFilterPanel
                      isOpen={isBacklogListFilterOpen}
                      onClose={() => setIsBacklogListFilterOpen(false)}
                      filters={backlogListFilters}
                      onChange={setBacklogListFilters}
                      buttonRef={backlogListFilterBtnRef}
                      taskTypes={taskTypes}
                      taskStatuses={taskStatuses}
                      onAddType={handleAddCustomType}
                      onAddStatus={handleAddCustomStatus}
                      dynamicAssignees={dynamicAssignees}
                    />
                  </div>
                  <TaskGroupButton
                    value={backlogListGroupBy}
                    onChange={setBacklogListGroupBy}
                    fields={LIST_GROUP_FIELDS}
                  />
                </div>
              </div>
              
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-800/50 uppercase border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Key</th>
                      <th className="px-4 py-3 font-medium">Task</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Assignee</th>
                      <th className="px-4 py-3 font-medium">Due Date</th>
                      <th className="px-4 py-3 font-medium">Priority</th>
                      <th className="px-4 py-3 font-medium">Sprint Number</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredSprintBacklogTasks.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                          {sprintBacklogTasks.length === 0 
                            ? 'There are no incomplete tasks from previous sprints yet.' 
                            : 'No backlog tasks match the current filter criteria.'}
                        </td>
                      </tr>
                    ) : (() => {
                      const renderBacklogListRow = (task, index) => (
                        <tr key={task.id || task.key || `backlog-${index}`} className={`transition-colors ${getPrioritySurfaceClasses(task.priority, task.dueDate || task.due_date, task.status, 'row')}`}>
                          <td className="px-4 py-3 font-medium text-slate-700 dark:text-slate-300">{task.type || 'Task'}</td>
                          <td className="px-4 py-3 text-blue-600 dark:text-blue-400">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{task.key}</span>
                              {task.syncStatus === 'failed' && (
                                <span 
                                  onClick={(e) => handleRetryTaskSync(e, task)}
                                  title="Not saved to database — click to retry" 
                                  className="inline-flex items-center text-amber-500 hover:text-amber-600 dark:text-amber-400 cursor-pointer shrink-0"
                                >
                                  <AlertTriangle size={13} />
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{getSprintTaskTitle(task) || '—'}</td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded text-xs">{task.status || 'To Do'}</span>
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{task.assignee || 'Unassigned'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{task.dueDate || '—'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{task.priority || 'Medium'}</td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-1 bg-yellow-500/10 text-yellow-700 dark:text-yellow-500 rounded text-xs font-medium">
                              {task.sprintNumber || 'Sprint 1'}
                            </span>
                          </td>
                        </tr>
                      );
                      return backlogListGroupBy ? (
                        <TaskGroupedTableBody
                          groups={groupedBacklogList}
                          colSpan={8}
                          collapsedMap={collapsedGroups}
                          onToggleGroup={toggleGroupCollapse}
                          renderTaskRow={renderBacklogListRow}
                        />
                      ) : filteredSprintBacklogTasks.map(renderBacklogListRow);
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
            </>
          )}

          {/* The 'Board' Render Block */}
          {activeView === 'board' && (
            <>
              <TodaysPriorityStrip
                isOpen={mySprintFocus}
                focusedTasks={mySprintFocusTasksAll}
                onClearFocus={() => setMySprintFocus(false)}
              />
              {/* Filter & Group Toolbar just below Active Sprint div in board view */}
              <div className="flex items-center justify-start gap-2 mb-4 flex-wrap">
                <button
                  type="button"
                  onClick={() => setMySprintFocus(prev => !prev)}
                  aria-pressed={mySprintFocus}
                  title="Filter strictly to active sprint tasks assigned to you, pinning tasks due today or within 48 hours"
                  className={`border rounded-md px-3 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                    mySprintFocus
                      ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500 shadow-sm'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <Target className={`w-4 h-4 ${mySprintFocus ? 'text-amber-600 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'}`} />
                  <span>My Sprint Focus</span>
                  {mySprintUrgentCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                      {mySprintUrgentCount} &le;48h
                    </span>
                  ) : mySprintFocusTasksAll.length > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                      {mySprintFocusTasksAll.length}
                    </span>
                  ) : null}
                </button>
                <div className="relative">
                  <button
                    ref={activeBoardFilterBtnRef}
                    type="button"
                    onClick={() => setIsActiveBoardFilterOpen(prev => !prev)}
                    className={`border rounded-md px-3.5 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                      isActiveBoardFilterOpen || activeBoardFilterCount > 0
                        ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-500 shadow-sm'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                    title={isActiveBoardFilterOpen ? "Close filters" : "Open filter panel"}
                  >
                    <ListFilter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                    <span>Filter</span>
                    {activeBoardFilterCount > 0 && (
                      <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center -mr-0.5">
                        {activeBoardFilterCount}
                      </span>
                    )}
                  </button>

                  <TaskFilterPanel
                    isOpen={isActiveBoardFilterOpen}
                    onClose={() => setIsActiveBoardFilterOpen(false)}
                    filters={activeBoardFilters}
                    onChange={setActiveBoardFilters}
                    buttonRef={activeBoardFilterBtnRef}
                    taskTypes={taskTypes}
                    taskStatuses={taskStatuses}
                    onAddType={handleAddCustomType}
                    onAddStatus={handleAddCustomStatus}
                    dynamicAssignees={dynamicAssignees}
                    align="left"
                  />
                </div>
                <TaskGroupButton
                  value={activeBoardGroupBy}
                  onChange={setActiveBoardGroupBy}
                  fields={BOARD_GROUP_FIELDS}
                  align="left"
                />
              </div>

              {(() => {
                const renderPMBoardCard = (task, sourceDroppableId) => (
                  <div 
                    key={task.id} 
                    draggable 
                    onDragStart={(e) => handleDragStart(e, task.id, sourceDroppableId)}
                    className={`relative p-3 rounded-lg shadow-sm border transition-colors ${getPrioritySurfaceClasses(task.priority, task.dueDate || task.due_date, task.status, 'card')} ${editingTaskId === task.id ? 'editing-active' : ''}`}
                  >
                    {/* Three-dots Action Menu */}
                    <div className="absolute top-2 right-2 action-menu-container z-20">
                      <button
                        onClick={(e) => handleToggleActionMenu(e, task.id)}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 rounded transition-colors"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {activeDropdownId === task.id && (
                        <div className="absolute right-0 mt-1 w-32 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl z-50 overflow-hidden text-left">
                          <button
                            onClick={(e) => handleOpenBoardEditModal(e, task)}
                            className="w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2"
                          >
                            <Edit2 size={14} /> Edit
                          </button>
                          <button
                            onClick={(e) => handleDeleteTask(e, task.id)}
                            className="w-full px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2"
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white mb-2 pr-6" onClick={() => setSelectedTaskModal(task)} style={{cursor:'pointer'}}>{getSprintTaskTitle(task) || 'Untitled Task'}</div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{task.key || task.id}</span>
                        {task.syncStatus === 'failed' && (
                          <span 
                            onClick={(e) => handleRetryTaskSync(e, task)}
                            title="Not saved to database — click to retry" 
                            className="inline-flex items-center text-amber-500 hover:text-amber-600 dark:text-amber-400 cursor-pointer shrink-0"
                          >
                            <AlertTriangle size={12} />
                          </span>
                        )}
                      </span>
                      {task.assignee && task.assignee !== 'Unassigned' && (
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{task.assignee}</span>
                      )}
                    </div>
                  </div>
                );

                return activeBoardGroupBy ? (
                  <TaskBoardSwimlanes
                    groups={groupedActiveBoard}
                    boardColumns={boardColumns}
                    collapsedMap={collapsedGroups}
                    onToggleGroup={toggleGroupCollapse}
                    onDragOver={handleDragOver}
                    onDropInGroup={(e, dropId, col, group) => handleDrop(e, dropId, col, group)}
                    renderTaskCard={renderPMBoardCard}
                    renderColumnFooter={(column, group) => (
                      <button
                        onClick={() => handleInitiateTaskCreation('board', column, getGroupPrefill(group))}
                        className="flex items-center gap-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/50 hover:text-slate-800 dark:hover:text-slate-200 p-2 rounded-md w-full mt-1 transition-colors text-xs font-medium cursor-pointer"
                      >
                        <span>+</span> Create
                      </button>
                    )}
                  />
                ) : (
                  <div className="flex gap-4 overflow-x-auto pb-4 pt-2 h-full min-h-[600px] items-start">
                    {boardColumns.map(column => (
                      <div key={column} onDragOver={handleDragOver} onDrop={(e) => handleDrop(e, column, column)} className="min-w-[280px] w-[280px] bg-slate-50 dark:bg-slate-800/40 rounded-xl p-3 flex flex-col gap-3 border border-slate-200/60 dark:border-slate-700/30">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{column}</h3>
                          <span className="bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400 text-xs px-2 py-0.5 rounded-full">
                            {filteredBoardTasks.filter(t => t.status === column).length}
                          </span>
                        </div>
                        
                        {filteredBoardTasks.filter(t => t.status === column).length === 0 ? (
                          <div className="flex flex-col items-center justify-center text-center p-6 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                            <div className="w-10 h-10 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                              <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path></svg>
                            </div>
                            <p className="text-sm font-semibold mb-1 text-slate-700 dark:text-slate-200">No work items</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">Create a work item to get started. Work will appear here.</p>
                          </div>
                        ) : (
                          filteredBoardTasks.filter(t => t.status === column).map(task => renderPMBoardCard(task, column))
                        )}
                        {/* Inside the Kanban Column Mapping, at the bottom of the task list */}
                        {draftTask.columnId === column && draftTask.boardType === 'active' ? (
                          <div className="bg-white dark:bg-slate-800 border-2 border-blue-500 rounded-lg p-3 mt-2 shadow-lg">
                            <textarea 
                              autoFocus
                              placeholder="What needs to be done?"
                              className="w-full bg-transparent text-sm text-slate-900 dark:text-white resize-none outline-none mb-3"
                              rows={2}
                              value={draftTask.title}
                              onChange={(e) => setDraftTask({...draftTask, title: e.target.value})}
                              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSaveDraftTask())}
                            />
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                {/* Due Date Picker */}
                                <div className="relative group flex items-center justify-center p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded cursor-pointer" title={draftTask.dueDate || "Set due date"}>
                                  <Calendar size={14} className={draftTask.dueDate ? "text-blue-500 dark:text-blue-400" : "text-slate-400"} />
                                  <input 
                                    type="date" 
                                    value={draftTask.dueDate}
                                    className="absolute inset-0 opacity-0 cursor-pointer"
                                    onChange={(e) => setDraftTask({...draftTask, dueDate: e.target.value})}
                                  />
                                </div>
                                {/* Assignee Picker */}
                                <div className="relative group flex items-center justify-center p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded cursor-pointer" title={draftTask.assignee || "Assign member"}>
                                  <User size={14} className={draftTask.assignee !== 'Unassigned' ? "text-blue-500 dark:text-blue-400" : "text-slate-400"} />
                                  <select 
                                    value={draftTask.assignee}
                                    className="absolute inset-0 opacity-0 cursor-pointer w-full"
                                    onChange={(e) => setDraftTask({...draftTask, assignee: e.target.value})}
                                  >
                                    <option value="Unassigned" className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-300">Unassigned</option>
                                    {dynamicAssignees && dynamicAssignees.filter(a => a !== 'Unassigned').map((assigneeName, index) => (
                                      <option key={index} value={assigneeName} className="bg-white dark:bg-slate-800 text-slate-900 dark:text-white">{assigneeName}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                              <button onClick={handleSaveDraftTask} className="p-1.5 bg-blue-600 hover:bg-blue-700 rounded text-white transition-colors">
                                <CornerDownLeft size={14} />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button 
                            onClick={() => handleInitiateTaskCreation('board', column)}
                            className="flex items-center gap-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/50 hover:text-slate-800 dark:hover:text-slate-200 p-2 rounded-md w-full mt-2 transition-colors text-sm font-medium"
                          >
                            <span>+</span> Create
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}

            {/* --- START BACKLOG BOARD UI --- */}
            <div className="mt-12">
              {/* Backlog Header */}
              <div className="flex items-center justify-between px-5 py-3 mb-6 bg-slate-100 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-700/50 rounded-lg">
                <div>
                  <h2 className="text-md font-semibold text-slate-800 dark:text-slate-300">Project Backlog</h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Staging area for upcoming sprints</span>
                </div>

                {/* Filter & Group Toolbar at opposite end of Project Backlog div */}
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <button
                      ref={backlogBoardFilterBtnRef}
                      type="button"
                      onClick={() => setIsBacklogBoardFilterOpen(prev => !prev)}
                      className={`border rounded-md px-3.5 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                        isBacklogBoardFilterOpen || backlogBoardFilterCount > 0
                          ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-500 shadow-sm'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                      title={isBacklogBoardFilterOpen ? "Close filters" : "Open filter panel"}
                    >
                      <ListFilter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                      <span>Filter</span>
                      {backlogBoardFilterCount > 0 && (
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center -mr-0.5">
                          {backlogBoardFilterCount}
                        </span>
                      )}
                    </button>

                    <TaskFilterPanel
                      isOpen={isBacklogBoardFilterOpen}
                      onClose={() => setIsBacklogBoardFilterOpen(false)}
                      filters={backlogBoardFilters}
                      onChange={setBacklogBoardFilters}
                      buttonRef={backlogBoardFilterBtnRef}
                      taskTypes={taskTypes}
                      taskStatuses={taskStatuses}
                      onAddType={handleAddCustomType}
                      onAddStatus={handleAddCustomStatus}
                      dynamicAssignees={dynamicAssignees}
                      align="left"
                    />
                  </div>
                  <TaskGroupButton
                    value={backlogBoardGroupBy}
                    onChange={setBacklogBoardGroupBy}
                    fields={BOARD_GROUP_FIELDS}
                    align="right"
                  />
                </div>
              </div>

              {/* Backlog Columns / Swimlanes Container */}
              {(() => {
                const renderPMBacklogBoardCard = (task, sourceDroppableId) => (
                  <div 
                    key={task.id} 
                    draggable 
                    onDragStart={(e) => handleDragStart(e, task.id, sourceDroppableId)}
                    className={`relative p-3 rounded-lg shadow-sm border transition-colors ${getPrioritySurfaceClasses(task.priority, task.dueDate || task.due_date, task.status, 'card')} ${editingTaskId === task.id ? 'editing-active' : ''}`}
                  >
                    {/* Three-dots Action Menu */}
                    <div className="absolute top-2 right-2 action-menu-container z-20">
                      <button
                        onClick={(e) => handleToggleActionMenu(e, task.id)}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 rounded transition-colors"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {activeDropdownId === task.id && (
                        <div className="absolute right-0 mt-1 w-32 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl z-50 overflow-hidden text-left">
                          <button
                            onClick={(e) => handleOpenBoardEditModal(e, task)}
                            className="w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2"
                          >
                            <Edit2 size={14} /> Edit
                          </button>
                          <button
                            onClick={(e) => handleDeleteTask(e, task.id)}
                            className="w-full px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2"
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white mb-2 pr-6" onClick={() => setSelectedTaskModal(task)} style={{cursor:'pointer'}}>{getSprintTaskTitle(task) || 'Untitled Task'}</div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{task.key || task.id}</span>
                        {task.syncStatus === 'failed' && (
                          <span 
                            onClick={(e) => handleRetryTaskSync(e, task)}
                            title="Not saved to database — click to retry" 
                            className="inline-flex items-center text-amber-500 hover:text-amber-600 dark:text-amber-400 cursor-pointer shrink-0"
                          >
                            <AlertTriangle size={12} />
                          </span>
                        )}
                      </span>
                      {task.assignee && task.assignee !== 'Unassigned' && (
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{task.assignee}</span>
                      )}
                    </div>
                  </div>
                );

                return backlogBoardGroupBy ? (
                  <TaskBoardSwimlanes
                    isBacklog
                    groups={groupedBacklogBoard}
                    boardColumns={boardColumns}
                    collapsedMap={collapsedGroups}
                    onToggleGroup={toggleGroupCollapse}
                    onDragOver={handleDragOver}
                    onDropInGroup={(e, dropId, col, group) => handleDrop(e, dropId, col, group)}
                    renderTaskCard={renderPMBacklogBoardCard}
                  />
                ) : (
                  <div className="flex gap-4 overflow-x-auto pb-4 opacity-80 hover:opacity-100 transition-opacity">
                    {boardColumns.map(column => {
                      const dropId = `backlog-${column.toLowerCase().replace(' ', '')}`;
                      const columnTasks = filteredBoardBacklogTasks.filter(task => task.status === column);

                      return (
                        <div 
                          key={dropId} 
                          id={dropId}
                          onDragOver={handleDragOver} 
                          onDrop={(e) => handleDrop(e, dropId, column)}
                          className="flex-shrink-0 w-80 bg-slate-50 dark:bg-slate-800/40 rounded-xl p-3 flex flex-col gap-3 border border-slate-200/60 dark:border-slate-700/30"
                        >
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{column}</h3>
                            <span className="bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400 text-xs px-2 py-0.5 rounded-full">
                              {columnTasks.length}
                            </span>
                          </div>
                          
                          {columnTasks.length === 0 ? (
                            <div className="flex flex-col items-center justify-center text-center p-6 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                              <div className="w-10 h-10 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                                <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"></path></svg>
                              </div>
                              <p className="text-sm font-semibold mb-1 text-slate-700 dark:text-slate-200">No work items</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">Create a work item to get started. Work will appear here.</p>
                            </div>
                          ) : (
                            columnTasks.map(task => renderPMBacklogBoardCard(task, dropId))
                          )}
                          {/* Inside the Kanban Column Mapping, at the bottom of the task list */}
                          {draftTask.columnId === column && draftTask.boardType === 'backlog' ? (
                            <div className="bg-white dark:bg-slate-800 border-2 border-blue-500 rounded-lg p-3 mt-2 shadow-lg">
                              <textarea 
                                autoFocus
                                placeholder="What needs to be done?"
                                className="w-full bg-transparent text-sm text-slate-900 dark:text-white resize-none outline-none mb-3"
                                rows={2}
                                value={draftTask.title}
                                onChange={(e) => setDraftTask({...draftTask, title: e.target.value})}
                                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSaveDraftTask())}
                              />
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <div className="relative group flex items-center justify-center p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded cursor-pointer" title={draftTask.dueDate || "Set due date"}>
                                    <Calendar size={14} className={draftTask.dueDate ? "text-blue-500 dark:text-blue-400" : "text-slate-400"} />
                                    <input 
                                      type="date" 
                                      value={draftTask.dueDate}
                                      className="absolute inset-0 opacity-0 cursor-pointer"
                                      onChange={(e) => setDraftTask({...draftTask, dueDate: e.target.value})}
                                    />
                                  </div>
                                  <div className="relative group flex items-center justify-center p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded cursor-pointer" title={draftTask.assignee || "Assign member"}>
                                    <User size={14} className={draftTask.assignee !== 'Unassigned' ? "text-blue-500 dark:text-blue-400" : "text-slate-400"} />
                                    <select 
                                      value={draftTask.assignee}
                                      className="absolute inset-0 opacity-0 cursor-pointer w-full"
                                      onChange={(e) => setDraftTask({...draftTask, assignee: e.target.value})}
                                    >
                                      <option value="Unassigned" className="bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-300">Unassigned</option>
                                      {dynamicAssignees && dynamicAssignees.filter(a => a !== 'Unassigned').map((assigneeName, index) => (
                                        <option key={index} value={assigneeName} className="bg-white dark:bg-slate-800 text-slate-900 dark:text-white">{assigneeName}</option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                                <button onClick={handleSaveDraftTask} className="p-1.5 bg-blue-600 hover:bg-blue-700 rounded text-white transition-colors">
                                  <CornerDownLeft size={14} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button 
                              onClick={() => setDraftTask({ columnId: column, boardType: 'backlog', title: '', assignee: 'Unassigned', dueDate: '' })}
                              className="flex items-center gap-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/50 hover:text-slate-800 dark:hover:text-slate-200 p-2 rounded-md w-full mt-2 transition-colors text-sm font-medium"
                            >
                              <span>+</span> Create
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
            {/* --- END BACKLOG BOARD UI --- */}
            </>
          )}
          {/* Docs View */}
          {activeView === 'docs' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-sm flex flex-col min-h-[500px]">
              {/* Header & Actions */}
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">Project Documentation</h2>
                
                {/* Hidden Input & Trigger Button */}
                <input 
                  type="file" 
                  multiple 
                  ref={docsFileInputRef} 
                  onChange={handleDocsUpload} 
                  className="hidden" 
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.png,.jpg,.jpeg"
                />
                <button 
                  onClick={() => docsFileInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 bg-yellow-500 hover:bg-yellow-600 rounded-md shadow-sm transition-colors"
                >
                  <UploadCloud size={16} />
                  Import data
                </button>
              </div>

              {/* Content Area */}
              <div className="p-6 flex-1">
                {workspaceDocs.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-12 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-900/50">
                    <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4 text-slate-400">
                      <FileText size={24} />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">No documents added yet</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm">
                      Upload project plans, architecture diagrams, and resource files to keep your team aligned.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {workspaceDocs.map(doc => (
                      <div key={doc.id} onClick={() => handleOpenInNewTab(doc)} className="group flex flex-col p-4 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-yellow-500 dark:hover:border-yellow-500 transition-all bg-white dark:bg-slate-800/50 shadow-sm hover:shadow-md cursor-pointer relative">
                        <div className="flex items-start justify-between mb-3">
                          <div className={`p-2 rounded-md ${['pdf'].includes(doc.extension) ? 'bg-red-100 text-red-600 dark:bg-red-900/30' : ['xls', 'xlsx', 'csv'].includes(doc.extension) ? 'bg-green-100 text-green-600 dark:bg-green-900/30' : 'bg-blue-100 text-blue-600 dark:bg-blue-900/30'}`}>
                            <File size={20} />
                          </div>
                          <div className="flex items-center gap-1">
                            <button 
                              onClick={(e) => { e.stopPropagation(); handleDownloadDoc(doc); }}
                              className="text-slate-400 hover:text-yellow-500 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                              title="Download document"
                            >
                              <DownloadCloud size={16} />
                            </button>
                            <button 
                              onClick={(e) => handleDeleteDoc(e, doc.id)}
                              className="text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700"
                              title="Delete document"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mb-1" title={doc.name}>
                          {doc.name}
                        </h4>
                        <div className="flex items-center justify-between mt-auto pt-2">
                          <span className="text-xs text-slate-500 dark:text-slate-400">{doc.size}</span>
                          <span className="text-xs text-slate-400 dark:text-slate-500">{doc.uploadDate}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sprint History & Velocity Archive View */}
          {activeView === 'sprint_history' &&
            String(user?.organization_status || 'active').toLowerCase() !== 'inactive' && (
            <SprintHistoryArchive
              selectedWorkspace={selectedWorkspace}
              onBackToSprint={() => setActiveView('list')}
              refreshTrigger={sprintArchiveRefreshKey}
            />
          )}
        </>
      )}
          </div>
        )}

      {isAddTaskModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 relative">
            <form onSubmit={handleAddTask}>
              <div className="mb-4">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Task Name
                </label>
                <input 
                  type="text"
                  value={newTaskName}
                  onChange={(e) => setNewTaskName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  required
                />
              </div>
              <div className="flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsAddTaskModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="px-4 py-2 text-sm font-medium text-white bg-yellow-500 hover:bg-yellow-600 rounded-md transition-colors"
                >
                  Save Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {isCreateListTaskOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl p-6 relative">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Create List Task</h2>
            <form onSubmit={handleAddListTask}>
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Type
                  </label>
                  <select
                    value={listTaskForm.type}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, type: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  >
                    <option value="Task">Task</option>
                    <option value="Bug">Bug</option>
                    <option value="Epic">Epic</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Description
                  </label>
                  <input 
                    type="text"
                    value={listTaskForm.description}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, description: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={listTaskForm.status}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, status: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  >
                    <option value="To Do">To Do</option>
                    <option value="In Progress">In Progress</option>
                    <option value="In Review">In Review</option>
                    <option value="Done">Done</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Assignee
                  </label>
                  <input 
                    type="text"
                    placeholder="Unassigned"
                    value={listTaskForm.assignee}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, assignee: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Priority
                  </label>
                  <select
                    value={listTaskForm.priority}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, priority: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Due Date
                  </label>
                  <input 
                    type="date"
                    value={listTaskForm.dueDate}
                    onChange={(e) => setListTaskForm({ ...listTaskForm, dueDate: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsCreateListTaskOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="px-4 py-2 text-sm font-medium text-white bg-yellow-500 hover:bg-yellow-600 rounded-md transition-colors"
                >
                  Save Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isSprintSetupOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 relative">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Set Sprint Duration</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">Choose the duration for this sprint to get started.</p>
            <div className="flex flex-col gap-3">
              {[1, 2, 3, 4].map((weeks) => (
                <button
                  key={weeks}
                  onClick={() => handleSetSprintDuration(weeks)}
                  className="w-full py-2.5 px-4 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {weeks} Week{weeks > 1 ? 's' : ''}
                </button>
              ))}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setIsSprintSetupOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {completedTaskConfirmTarget && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in"
          onClick={(e) => e.target === e.currentTarget && setCompletedTaskConfirmTarget(null)}
        >
          <div className="w-full max-w-md p-6 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 relative animate-scale-up">
            <div className="flex items-start justify-between gap-3 pb-3.5 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    This particular task is already completed!
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    This task is currently marked as <span className="font-semibold text-emerald-600 dark:text-emerald-400">{completedTaskConfirmTarget.displayStatus || 'Done'}</span> in Overall Project Tasks. Continuing will let you route or re-queue it into an active Sprint List or Kanban Board.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompletedTaskConfirmTarget(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close confirmation modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 mb-5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">
                Completed Task
              </div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                {completedTaskConfirmTarget.task?.['Issue / Task / Enhancement'] || completedTaskConfirmTarget.task?.title || completedTaskConfirmTarget.task?.description || 'Untitled Task'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCompletedTaskConfirmTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = completedTaskConfirmTarget.task;
                  setCompletedTaskConfirmTarget(null);
                  if (target) {
                    setActionModalTasks([target]);
                  }
                }}
                className="btn-primary text-xs px-4 py-2 font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <span>Continue with this task</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {actionModalTasks && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in"
          onClick={(e) => e.target === e.currentTarget && setActionModalTasks(null)}
        >
          <div className="w-full max-w-md p-6 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 relative animate-scale-up">
            <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border border-yellow-500/20">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Add {actionModalTasks.length} Task(s) To:
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Route selected task to an active workspace view
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setActionModalTasks(null)} 
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button 
                onClick={() => routeTasksToView(actionModalTasks, 'list')} 
                className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 hover:bg-blue-50/60 dark:bg-slate-800/60 dark:hover:bg-slate-800 hover:border-blue-400 dark:hover:border-blue-500 transition-all group text-left shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 group-hover:bg-blue-500 group-hover:text-white transition-colors">
                    <List className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      Add in List view
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Organize tasks into active sprint list table
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-500 group-hover:translate-x-1 transition-all" />
              </button>

              <button 
                onClick={() => routeTasksToView(actionModalTasks, 'board')} 
                className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 hover:bg-indigo-50/60 dark:bg-slate-800/60 dark:hover:bg-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-all group text-left shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-500 group-hover:text-white transition-colors">
                    <LayoutGrid className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      Add in Board view
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Position tasks onto Kanban sprint workflow columns
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 group-hover:translate-x-1 transition-all" />
              </button>

              <button 
                onClick={() => { 
                  setIsMultiSelectMode(true); 
                  setSelectedTasks(prev => [...new Set([...prev, ...actionModalTasks])]); 
                  setActionModalTasks(null); 
                }} 
                className="w-full flex items-center justify-between p-3 rounded-xl border border-dashed border-yellow-400/80 dark:border-yellow-500/50 bg-yellow-50/50 hover:bg-yellow-100/50 dark:bg-yellow-500/5 dark:hover:bg-yellow-500/10 text-left transition-all group"
              >
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-yellow-500/15 text-yellow-600 dark:text-yellow-400">
                    <CheckSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-yellow-800 dark:text-yellow-400">
                      Select more tasks
                    </div>
                    <div className="text-[11px] text-yellow-700/70 dark:text-yellow-500/70">
                      Enable multi-select mode to choose additional tasks
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-yellow-600 dark:text-yellow-400 group-hover:translate-x-1 transition-transform" />
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button 
                onClick={() => setActionModalTasks(null)} 
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {isCreationSourceModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-sm p-6 bg-white dark:bg-slate-900 rounded-lg shadow-xl border border-slate-200 dark:border-slate-800">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-4">Make current selection from..</h3>
            <div className="flex flex-col gap-3">
              <button
                onClick={() => {
                  setIsCreationSourceModalOpen(false);
                  setActiveView('overall');
                  setIsMultiSelectMode(true);
                }}
                className="w-full text-left px-4 py-2 rounded border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 font-medium text-slate-900 dark:text-white"
              >
                Select from overall task list
              </button>
              <button
                onClick={() => {
                  setIsCreationSourceModalOpen(false);
                  setIsCreateListTaskOpen(true);
                }}
                className="w-full text-left px-4 py-2 rounded border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 font-medium text-slate-900 dark:text-white"
              >
                Create new task
              </button>
              {allBacklogTasks.length > 0 && (
                <button
                  onClick={() => {
                    setIsCreationSourceModalOpen(false);
                    setIsBacklogPickerOpen(true);
                  }}
                  className="w-full text-left px-4 py-2 rounded border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 font-medium flex items-center justify-between text-slate-900 dark:text-white"
                >
                  <span>Add from backlog tasks</span>
                  <span className="text-xs bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 font-semibold px-2 py-0.5 rounded-full">
                    {allBacklogTasks.length}
                  </span>
                </button>
              )}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => {
                  setIsCreationSourceModalOpen(false);
                  setPullOrigin(null);
                }}
                className="text-sm font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {isBacklogPickerOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Add from Backlog Tasks
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Click any task to add it into the active {(pullOrigin === 'board' || activeView === 'board') ? 'board' : 'list'}
                </p>
              </div>
              <button
                onClick={() => {
                  setIsBacklogPickerOpen(false);
                  setPullOrigin(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-md"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2 flex-1 divide-y divide-slate-100 dark:divide-slate-800">
              {allBacklogTasks.length === 0 ? (
                <div className="text-center py-10 text-slate-500 dark:text-slate-400 text-sm">
                  No backlog tasks available for this project.
                </div>
              ) : (
                allBacklogTasks.map((task) => (
                  <div
                    key={task.id || task.key}
                    onClick={() => handleAddBacklogTaskToActive(task)}
                    className="pt-2 pb-2 px-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer transition-all border border-transparent hover:border-slate-200 dark:hover:border-slate-700 flex items-center justify-between group"
                  >
                    <div className="flex-1 min-w-0 pr-4">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                          {task.key || task.id}
                        </span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {task.type || 'Task'}
                        </span>
                        {task.priority && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {task.priority}
                          </span>
                        )}
                        {task.sprintNumber && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-yellow-500/10 text-yellow-600 dark:text-yellow-400">
                            {task.sprintNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                        {getSprintTaskTitle(task) || 'Untitled Task'}
                      </p>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Assignee: {task.assignee || 'Unassigned'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddBacklogTaskToActive(task);
                      }}
                      className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-md bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 group-hover:bg-yellow-500 group-hover:text-slate-900 transition-colors shrink-0"
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => {
                  setIsBacklogPickerOpen(false);
                  setPullOrigin(null);
                }}
                className="px-4 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {isPullConfirmModalOpen && ( <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm"><div className="w-full max-w-sm p-6 bg-white dark:bg-slate-900 rounded-lg shadow-xl"><h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-6">Proceed with the current selection?</h3><div className="flex justify-end gap-3"><button onClick={() => setIsPullConfirmModalOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors">Cancel</button><button onClick={() => { routeTasksToView(selectedTasks, pullOrigin); setActiveView(pullOrigin === 'boardBacklog' ? 'board' : pullOrigin); setPullOrigin(null); setIsPullConfirmModalOpen(false); }} className="px-4 py-2 text-sm font-medium text-slate-900 bg-yellow-500 hover:bg-yellow-600 rounded-md shadow-sm transition-colors">Proceed</button></div></div></div> )}
      {/* Add Members Modal */}
      {isAddMembersModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-lg shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Add people to Workspace</h3>
              <button onClick={() => setIsAddMembersModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6">
              {/* Tabs */}
              <div className="flex gap-2 mb-6 bg-slate-100 dark:bg-slate-800/50 p-1 rounded-lg">
                <button 
                  onClick={() => setMemberTab('directory')} 
                  className={`flex-1 text-sm font-medium py-1.5 rounded-md transition-colors ${memberTab === 'directory' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                >
                  Add from workspace directory
                </button>
                <button 
                  onClick={() => setMemberTab('email')} 
                  className={`flex-1 text-sm font-medium py-1.5 rounded-md transition-colors ${memberTab === 'email' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'}`}
                >
                  Add from emails
                </button>
              </div>

              <form onSubmit={handleAddMembers}>
                {memberTab === 'directory' ? (
                  <div className="space-y-3 mb-6 max-h-[200px] overflow-y-auto pr-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Suggested Colleagues</p>
                    
                    {/* Dynamic Filtering Logic */}
                    {workspaceDirectory.filter(user => !workspaceMembers.some(member => member.email === user.email || member.id === user.id)).length === 0 ? (
                      <div className="text-center py-8 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700">
                        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">All directory members are already in this workspace.</p>
                      </div>
                    ) : (
                      workspaceDirectory
                        .filter(user => !workspaceMembers.some(member => member.email === user.email || member.id === user.id))
                        .map(user => (
                          <label key={user.id} className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors">
                            <div>
                              <p className="text-sm font-medium text-slate-900 dark:text-white">{user.name || user.full_name}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={selectedDirectoryUsers.some(u => u.email === user.email)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedDirectoryUsers(prev => [...prev, user]);
                                } else {
                                  setSelectedDirectoryUsers(prev => prev.filter(u => u.email !== user.email));
                                }
                              }}
                              className="w-4 h-4 text-yellow-500 rounded border-slate-300 focus:ring-yellow-500 dark:border-slate-600 dark:bg-slate-700 cursor-pointer shrink-0" 
                            />
                          </label>
                        ))
                    )}
                  </div>
                ) : (
                  <div className="mb-6">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Names or emails *</label>
                    <textarea 
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="e.g., maria@company.com, alex@company.com"
                      className="w-full h-24 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-yellow-500 resize-none"
                      required
                    />
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <button type="button" onClick={() => setIsAddMembersModalOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors">
                    Cancel
                  </button>
                  <button type="submit" className="px-4 py-2 text-sm font-medium text-slate-900 bg-yellow-500 hover:bg-yellow-600 rounded-md shadow-sm transition-colors">
                    Add Members
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Check Members Modal */}
      {isCheckMembersModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700/50 flex flex-col max-h-[80vh] overflow-hidden">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700/50">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Workspace Members</h3>
              <button 
                onClick={() => { setIsCheckMembersModalOpen(false); setIsRemoveMemberMode(false); setMembersToRemove([]); }} 
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors"
              >
                <X size={20} />
              </button>
            </div>
            
            {/* Modal Body */}
            <div className="p-6 overflow-y-auto flex-1">
              {workspaceMembers.length === 0 ? (
                <div className="text-center py-8">
                  <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-3 text-slate-400">
                    <Users size={24} />
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white mb-1">No members yet</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Click '+ Members' to invite your team.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Header row with Total and Trash Toggle */}
                  <div className="flex justify-between items-center mb-4">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">TOTAL: {workspaceMembers.length}</span>
                    <button 
                      onClick={() => { setIsRemoveMemberMode(!isRemoveMemberMode); setMembersToRemove([]); }}
                      className={`p-1.5 rounded transition-colors flex items-center gap-2 text-xs font-medium ${isRemoveMemberMode ? 'bg-red-500/10 text-red-500' : 'text-slate-500 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                      title={isRemoveMemberMode ? "Cancel removal" : "Remove members"}
                    >
                      <Trash2 size={14} />
                      {isRemoveMemberMode ? 'Cancel' : 'Remove'}
                    </button>
                  </div>
                  
                  {/* Member List */}
                  {workspaceMembers.map(member => (
                    <div key={member.id || member.email} className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700/50 rounded-lg bg-slate-50 dark:bg-slate-800/30">
                      <div className="flex items-center gap-3 min-w-0">
                        
                        {/* Dynamic Checkbox (Only visible in Remove Mode) */}
                        {isRemoveMemberMode && (
                          <input 
                            type="checkbox"
                            checked={membersToRemove.includes(member.id || member.email)}
                            onChange={(e) => {
                              const identifier = member.id || member.email;
                              if (e.target.checked) setMembersToRemove(prev => [...prev, identifier]);
                              else setMembersToRemove(prev => prev.filter(id => id !== identifier));
                            }}
                            className="w-4 h-4 text-red-600 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 focus:ring-red-500 cursor-pointer shrink-0"
                          />
                        )}
                        
                        {/* Avatar */}
                        {(() => {
                          const mAvatar = member.avatar_url || allUsers?.find(u => (member.id && u.id === member.id) || (member.email && u.email?.toLowerCase() === member.email?.toLowerCase()))?.avatar_url;
                          return (
                            <div className="w-8 h-8 rounded-full bg-yellow-500/10 text-yellow-600 dark:text-yellow-500 flex items-center justify-center text-sm font-bold uppercase shrink-0 overflow-hidden">
                              {mAvatar ? (
                                <img src={mAvatar} alt={member.name || 'Member'} className="w-full h-full object-cover" />
                              ) : (
                                member.name ? member.name.charAt(0) : '?'
                              )}
                            </div>
                          );
                        })()}
                        
                        {/* Name & Email */}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{member.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{member.email}</p>
                        </div>
                      </div>
                      
                      {/* Role Badge */}
                      <span className="text-[10px] px-2 py-1 rounded-full font-medium shrink-0 ml-2 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800/30">
                        {member.role || 'Member'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Dynamic Action Footer (Only visible in Remove Mode) */}
            {isRemoveMemberMode && (
              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700/50 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between mt-auto">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{membersToRemove.length} selected</span>
                <button 
                  onClick={handleRemoveSelectedMembers}
                  disabled={membersToRemove.length === 0}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:hover:bg-red-600 rounded-md shadow-sm transition-colors"
                >
                  Remove Selected
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Task Detail Modal Overlay */}
      {selectedTaskModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => { if (e.target === e.currentTarget) setSelectedTaskModal(null); }}>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">{selectedTaskModal.id}</span>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{selectedTaskModal.status}</span>
              </div>
              <button onClick={() => setSelectedTaskModal(null)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">{selectedTaskModal.taskName || selectedTaskModal.title || selectedTaskModal.description || 'Untitled Task'}</h2>
              
              <div className="grid grid-cols-2 gap-6 bg-slate-50 dark:bg-slate-800/30 p-4 rounded-lg border border-slate-200 dark:border-slate-800/50">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Assignee</label>
                  <div className="flex items-center gap-2 text-slate-800 dark:text-slate-300 font-medium">
                    {(() => {
                      const assigneeUser = allUsers?.find(u => u.full_name === selectedTaskModal.assignee || u.email === selectedTaskModal.assignee);
                      const aAvatar = selectedTaskModal.assigneeAvatar || assigneeUser?.avatar_url;
                      return aAvatar ? (
                        <img src={aAvatar} alt={selectedTaskModal.assignee} className="w-6 h-6 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-500 dark:text-blue-400 shrink-0"><User size={12}/></div>
                      );
                    })()}
                    {selectedTaskModal.assignee || 'Unassigned'}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Due Date</label>
                  <div className="text-slate-800 dark:text-slate-300 font-medium">{selectedTaskModal.dueDate || 'No date set'}</div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Priority</label>
                  <div className="text-slate-800 dark:text-slate-300 font-medium">{selectedTaskModal.priority || 'Medium'}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Kanban Task Edit Modal */}
      {boardEditTask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="p-6">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Edit Task: {boardEditTask.key || boardEditTask.id}</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Task Title</label>
                  <input
                    type="text"
                    value={boardEditTask.task || boardEditTask.title || ''}
                    onChange={(e) => setBoardEditTask({...boardEditTask, task: e.target.value, title: e.target.value})}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded p-2 text-slate-900 dark:text-white text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Status</label>
                    <select
                      value={boardEditTask.status || 'To Do'}
                      onChange={(e) => setBoardEditTask({...boardEditTask, status: e.target.value})}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded p-2 text-slate-900 dark:text-white text-sm focus:border-blue-500 focus:outline-none"
                    >
                      <option value="To Do">To Do</option>
                      <option value="In Progress">In Progress</option>
                      <option value="In Review">In Review</option>
                      <option value="Done">Done</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Priority</label>
                    <select
                      value={boardEditTask.priority || 'Medium'}
                      onChange={(e) => setBoardEditTask({...boardEditTask, priority: e.target.value})}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded p-2 text-slate-900 dark:text-white text-sm focus:border-blue-500 focus:outline-none"
                    >
                      <option value="Highest">Highest</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Assignee</label>
                    <input
                      type="text"
                      value={boardEditTask.assignee || ''}
                      onChange={(e) => setBoardEditTask({...boardEditTask, assignee: e.target.value})}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded p-2 text-slate-900 dark:text-white text-sm focus:border-blue-500 focus:outline-none"
                      placeholder="Unassigned"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Due Date</label>
                    <input
                      type="date"
                      value={boardEditTask.dueDate || ''}
                      onChange={(e) => setBoardEditTask({...boardEditTask, dueDate: e.target.value})}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded p-2 text-slate-900 dark:text-white text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-900/50">
              <button
                onClick={() => setBoardEditTask(null)}
                className="px-4 py-2 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-sm font-medium rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveBoardEdit}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors shadow-lg"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Executive Sprint Report Modal (Deck & PDF Export) */}
      {showExecutiveReportModal && (() => {
        const wsId = selectedWorkspace?.id;
        let cfg = sprintConfig;
        if (!cfg && wsId) {
          cfg = getSafeStorage(`pmpulse_sprintConfig_${wsId}`, null);
        }
        const startISO = parseSprintDateISO(cfg?.start) || parseSprintDateISO(cfg?.startDateISO) || '2026-09-23';
        const endISO = parseSprintDateISO(cfg?.end) || parseSprintDateISO(cfg?.endDateISO) || '2026-10-07';
        const sprintLabelStr = cfg?.start && cfg?.end ? `${cfg.start} — ${cfg.end}` : '23 Sept 2026 — 07 Oct 2026';
        
        let sprintTasks = (listTasks && listTasks.length > 0) ? listTasks : ((boardTasks && boardTasks.length > 0) ? boardTasks : []);
        if ((!sprintTasks || sprintTasks.length === 0) && wsId) {
          const storedList = getSafeStorage(`pmpulse_listTasks_${wsId}`, []);
          if (storedList && storedList.length > 0) {
            sprintTasks = storedList;
          } else {
            const storedBoard = getSafeStorage(`pmpulse_boardTasks_${wsId}`, []);
            if (storedBoard && storedBoard.length > 0) sprintTasks = storedBoard;
          }
        }

        return (
          <ExecutiveSprintReportModal
            projectId={selectedWorkspace?.id || 'fleet'}
            dateFrom={startISO}
            dateTo={endISO}
            sprintConfig={cfg}
            sprintLabel={sprintLabelStr}
            activeSprintTasks={sprintTasks}
            onClose={() => setShowExecutiveReportModal(false)}
          />
        );
      })()}

      {/* Role-Scoped Conversational AI Copilot */}
      <AICopilotPanel
        role="pm"
        title="PM AI Copilot"
        subtitle="Team Workload, Sprints & Blockers"
        endpoint="/copilot/pm"
        userName={currentUser?.fullName || currentUser?.name || user?.full_name || user?.fullName || 'Project Manager'}
        suggestedInquiries={[
          "Which projects under my management have overdue or high-priority tasks?",
          "Summarize today's team daily logs and highlight any active blockers.",
          "Which team members have the heaviest active workload right now?",
          "Give me a status summary of all active sprints in my projects."
        ]}
      />

      <AccessDeniedToast
        toast={accessDeniedToast}
        onDismiss={() => setAccessDeniedToast(null)}
        durationMs={5000}
      />
    </div>
  );
}

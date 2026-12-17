import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import PersonalProfile from './PersonalProfile';
import AccessDeniedToast, { verifyOrgAnalyticsAccess } from './AccessDeniedToast';
import {
  Users,
  UserPlus,
  Mail,
  Briefcase,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  Shield,
  Key,
  Sparkles,
  RefreshCw,
  Search,
  X,
  Trash2,
  UserMinus,
  Edit,
  Layers,
  AlertCircle,
  LayoutGrid,
  Table as TableIcon,
  ChevronLeft,
  ChevronRight,
  MoreVertical
} from 'lucide-react';

const EditContributorModal = ({ data, onClose, onSaved }) => {
  const [fullName, setFullName] = useState(data?.full_name || '');
  const [roleTitle, setRoleTitle] = useState(data?.role_title || '');
  const [email, setEmail] = useState(data?.email || '');
  const [gmailId, setGmailId] = useState(data?.gmail_id || '');
  const [status, setStatus] = useState(
    (data?.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setFullName(data?.full_name || '');
    setRoleTitle(data?.role_title || '');
    setEmail(data?.email || '');
    setGmailId(data?.gmail_id || '');
    setStatus((data?.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active');
    setError('');
  }, [data]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanName = fullName.trim();
    const cleanRole = roleTitle.trim();
    const cleanEmail = email.trim();
    const cleanGmail = gmailId.trim();

    if (!cleanName || !cleanRole || !cleanEmail) {
      setError('Name, Role, and Work Email are required.');
      return;
    }

    if (cleanGmail && !/^[a-zA-Z0-9._+-]+(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})?$/.test(cleanGmail)) {
      setError('Personal GmailId must be alphanumeric (e.g., maya.chen99@gmail.com).');
      return;
    }

    setSaving(true);
    try {
      const res = await api.employees.update(data.id, {
        full_name: cleanName,
        role_title: cleanRole,
        email: cleanEmail,
        gmail_id: cleanGmail,
        status,
      });
      onSaved(res.employee);
    } catch (err) {
      setError(err.message || 'Failed to save contributor details.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 w-screen h-screen z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={e => e.target === e.currentTarget && !saving && onClose()}
    >
      <div
        className="w-full max-w-md jira-card p-6 border shadow-2xl space-y-4 animate-fade-up max-h-[92vh] overflow-y-auto"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-bold text-base" style={{ color: 'var(--color-text-1)' }}>
            Edit Contributor Details
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg text-xs font-medium bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-[11px] font-bold mb-1 uppercase tracking-wider" style={{ color: 'var(--color-text-2)' }}>
              Name *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="jira-input w-full"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold mb-1 uppercase tracking-wider" style={{ color: 'var(--color-text-2)' }}>
              Role *
            </label>
            <input
              type="text"
              required
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="e.g., Frontend Developer, Backend Developer"
              className="jira-input w-full"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold mb-1 uppercase tracking-wider" style={{ color: 'var(--color-text-2)' }}>
              Email *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="jira-input w-full"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold mb-1 uppercase tracking-wider" style={{ color: 'var(--color-text-2)' }}>
              Personal GmailId
            </label>
            <input
              type="text"
              value={gmailId}
              onChange={(e) => setGmailId(e.target.value)}
              placeholder="e.g., maya.chen99@gmail.com"
              className="jira-input w-full"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold mb-1.5 uppercase tracking-wider" style={{ color: 'var(--color-text-2)' }}>
              Status *
            </label>
            <div
              className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-3"
              style={{ background: 'var(--table-th-bg)' }}
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--color-text-1)' }}>
                  Contributor Status:
                </span>
                <span
                  className={`lozenge ${
                    status === 'active'
                      ? 'lozenge-success'
                      : 'bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {status === 'active' ? 'Active' : 'Inactive'}
                </span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={status === 'active'}
                aria-label="Toggle contributor status"
                onClick={() => setStatus((prev) => (prev === 'active' ? 'inactive' : 'active'))}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[var(--accent-gold)] ${
                  status === 'active' ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                }`}
                title={`Click to set status to ${status === 'active' ? 'Inactive' : 'Active'}`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    status === 'active' ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-secondary cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default function WorkforceDirectory({ onSelectEmployee360, persistedState, onPersistState }) {
  const { user, updateUser } = useAuth();
  const [accessDeniedToast, setAccessDeniedToast] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [pmProjectIds, setPmProjectIds] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => persistedState?.search ?? '');
  const [activeKpiFilter, setActiveKpiFilter] = useState(() => persistedState?.activeKpiFilter ?? 'all'); // 'all' | 'multi' | 'bench'
  const [showAddModal, setShowAddModal] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null); // { id, full_name }
  const [removing, setRemoving] = useState(false);

  // Edit State
  const [editingContributor, setEditingContributor] = useState(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Read-only profile popup state
  const [viewingProfileEmployee, setViewingProfileEmployee] = useState(null);

  // View Mode: Grid (Cards) vs Table (Tabular Display)
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('pmpulse_workforce_view_mode') || 'grid';
    } catch {
      return 'grid';
    }
  });
  const [tablePage, setTablePage] = useState(() => persistedState?.tablePage ?? 1);
  const didMountFilterRef = useRef(false);
  const onPersistStateRef = useRef(onPersistState);
  onPersistStateRef.current = onPersistState;
  const [openKebabEmployeeId, setOpenKebabEmployeeId] = useState(null);
  const kebabContainerRef = useRef(null);

  useEffect(() => {
    if (!openKebabEmployeeId) return;
    const handleClickOutside = (e) => {
      if (kebabContainerRef.current && !kebabContainerRef.current.contains(e.target)) {
        setOpenKebabEmployeeId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openKebabEmployeeId]);

  // Organization Contributor & Intern Pool picker modal state
  const [showOrgPoolModal, setShowOrgPoolModal] = useState(false);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolContributors, setPoolContributors] = useState([]);
  const [poolInterns, setPoolInterns] = useState([]);
  const [poolSearch, setPoolSearch] = useState('');
  const [addingPoolUserId, setAddingPoolUserId] = useState(null);

  // New employee form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleTitle, setRoleTitle] = useState('Senior Frontend Developer');
  const [employmentType, setEmploymentType] = useState('Full Time Contributor');
  const [dob, setDob] = useState('');
  const [personalGmailId, setPersonalGmailId] = useState('');
  const [password, setPassword] = useState('password123');
  const [submitting, setSubmitting] = useState(false);

  const fetchDirectory = async () => {
    try {
      setLoading(true);
      const [empRes, projRes] = await Promise.all([
        api.employees.getAll(),
        api.projects.getAll().catch(() => null),
      ]);
      setEmployees(empRes.employees || []);
      if (projRes && Array.isArray(projRes.projects)) {
        setPmProjectIds(new Set(projRes.projects.map(p => String(p.id))));
      }
    } catch (err) {
      console.error('Failed to fetch workforce directory:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDirectory();

    const handleSyncTasks = () => {
      fetchDirectory();
    };

    window.addEventListener('storage', handleSyncTasks);
    window.addEventListener('pmpulse_listTasks_updated', handleSyncTasks);
    window.addEventListener('pmpulse_boardTasks_updated', handleSyncTasks);
    window.addEventListener('pmpulse_workspaceTasks_updated', handleSyncTasks);
    window.addEventListener('pmpulse_avatar_updated', handleSyncTasks);

    return () => {
      window.removeEventListener('storage', handleSyncTasks);
      window.removeEventListener('pmpulse_listTasks_updated', handleSyncTasks);
      window.removeEventListener('pmpulse_boardTasks_updated', handleSyncTasks);
      window.removeEventListener('pmpulse_workspaceTasks_updated', handleSyncTasks);
      window.removeEventListener('pmpulse_avatar_updated', handleSyncTasks);
    };
  }, []);

  // Lock body scroll whenever any modal is open
  useEffect(() => {
    const isAnyModalOpen = showAddModal || showOrgPoolModal || !!removeTarget || isEditModalOpen;
    if (isAnyModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    // Cleanup on unmount
    return () => {
      document.body.style.overflow = '';
    };
  }, [showAddModal, showOrgPoolModal, removeTarget, isEditModalOpen]);

  const openOrgPoolModal = async () => {
    setShowOrgPoolModal(true);
    setPoolSearch('');
    try {
      setPoolLoading(true);
      const res = await api.employees.getPool();
      setPoolContributors(res.contributors || []);
      setPoolInterns(res.interns || []);
    } catch (err) {
      console.error('Failed to load organization contributor pool:', err);
    } finally {
      setPoolLoading(false);
    }
  };

  const handleAddFromPool = async (poolUser) => {
    try {
      setAddingPoolUserId(poolUser.id);
      await api.employees.assignFromPool(poolUser.id);
      const markAdded = (list) => list.map(u => u.id === poolUser.id ? { ...u, is_added: 1 } : u);
      setPoolContributors(prev => markAdded(prev));
      setPoolInterns(prev => markAdded(prev));
      await fetchDirectory();
    } catch (err) {
      alert(`Failed to add contributor: ${err.message}`);
    } finally {
      setAddingPoolUserId(null);
    }
  };

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    if (!fullName || !email || !roleTitle || !dob || !personalGmailId || !password) {
      alert('Please fill out all fields including Date of Birth and Personal GmailId.');
      return;
    }

    if (!/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(personalGmailId.trim())) {
      alert('Please enter a valid Personal GmailId (e.g., maya.chen99@gmail.com).');
      return;
    }

    setSubmitting(true);
    try {
      const resolvedLoginUrl =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
          ? 'http://72.61.250.112:10050'
          : window.location.origin;
      const res = await api.employees.create({
        full_name: fullName,
        email,
        role_title: roleTitle,
        employment_type: employmentType,
        dob,
        gmail_id: personalGmailId.trim().toLowerCase(),
        password,
        login_url: resolvedLoginUrl
      });
      if (res?.mail?.sent) {
        alert(`Contributor profile for ${fullName} created successfully!\nCredentials emailed to ${res.mail.recipient}.`);
      } else {
        alert(`Contributor profile for ${fullName} created, but credentials email was not delivered (${res?.mail?.reason || 'SMTP not configured'}).`);
      }
      setShowAddModal(false);
      setFullName('');
      setEmail('');
      setDob('');
      setPersonalGmailId('');
      setEmploymentType('Full Time Contributor');
      fetchDirectory();
    } catch (err) {
      alert(`Failed to onboard employee: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveEmployee = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await api.employees.remove(removeTarget.id);
      setRemoveTarget(null);
      fetchDirectory();
    } catch (err) {
      alert(`Failed to remove employee: ${err.message}`);
    } finally {
      setRemoving(false);
    }
  };

  // ── Workforce Directory KPIs Calculation ───────────────────────────
  // 1. Total Headcount: total number of members (div cards) present in directory
  const totalHeadcount = employees.length;

  // Reconcile project counts combining DB records and workspace members from localStorage (strictly scoped to this PM's projects)
  const getEmployeeProjectCount = (emp) => {
    let storageCount = 0;
    if (pmProjectIds instanceof Set) {
      try {
        const storageProjects = new Set();
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('pmpulse_workspaceMembers_')) {
            const wsId = key.replace('pmpulse_workspaceMembers_', '');
            if (!pmProjectIds.has(String(wsId))) continue;
            const raw = localStorage.getItem(key);
            if (raw) {
              const list = JSON.parse(raw);
              if (Array.isArray(list)) {
                const found = list.some(m => {
                  if (m.id && emp.id && String(m.id) === String(emp.id)) return true;
                  const mName = (m.name || m.full_name || '').trim().toLowerCase();
                  const eName = (emp.full_name || '').trim().toLowerCase();
                  if (mName && eName && mName === eName) return true;
                  const mEmail = (m.email || '').trim().toLowerCase();
                  const eEmail = (emp.email || '').trim().toLowerCase();
                  if (mEmail && eEmail && mEmail === eEmail) return true;
                  return false;
                });
                if (found) {
                  storageProjects.add(wsId);
                }
              }
            }
          }
        }
        storageCount = storageProjects.size;
      } catch (err) {
        console.error('Error computing local workspace memberships:', err);
      }
    }
    const dbCount = Number(emp.project_count) || 0;
    return Math.max(dbCount, storageCount);
  };

  // Reconcile and calculate total active tasks assigned to this employee across this PM's projects (List & Board views)
  const getEmployeeActiveTaskCount = (emp) => {
    let storageActiveCount = 0;
    if (pmProjectIds instanceof Set) {
      try {
        const countedTaskKeys = new Set();

        // Scan localStorage keys strictly for this PM's project listTasks and boardTasks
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
            if (!pmProjectIds.has(String(projectId))) continue;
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
    }

    const dbCount = Number(emp.active_task_count) || 0;
    return Math.max(dbCount, storageActiveCount);
  };

  // 2. MultiProject Staff: members working on >1 project
  const multiProjectStaff = employees.filter(emp => getEmployeeProjectCount(emp) > 1).length;

  // 3. Available / Bench: members not present in any project (0 assigned projects)
  const availableMembers = employees.filter(emp => getEmployeeProjectCount(emp) === 0).length;

  // 4. Full Time Contributor: members with category 'Full Time Contributor'
  const fullTimeContributors = employees.filter(emp => !emp.employment_type || !emp.employment_type.toLowerCase().includes('intern')).length;

  // 5. Intern: members with category 'Intern'
  const internContributors = employees.filter(emp => emp.employment_type && emp.employment_type.toLowerCase().includes('intern')).length;

  // ── Filtered Employees (Search + KPI Click Filter) ─────────────────
  const filteredEmployees = useMemo(() => {
    return employees.filter(e => {
      // 1. KPI Filter
      if (activeKpiFilter === 'multi') {
        if (getEmployeeProjectCount(e) <= 1) return false;
      } else if (activeKpiFilter === 'bench') {
        if (getEmployeeProjectCount(e) !== 0) return false;
      } else if (activeKpiFilter === 'fulltime') {
        if (e.employment_type && e.employment_type.toLowerCase().includes('intern')) return false;
      } else if (activeKpiFilter === 'intern') {
        if (!e.employment_type || !e.employment_type.toLowerCase().includes('intern')) return false;
      }

      // 2. Search query filter
      if (search.trim()) {
        const term = search.toLowerCase();
        const matches =
          (e.full_name && e.full_name.toLowerCase().includes(term)) ||
          (e.role_title && e.role_title.toLowerCase().includes(term)) ||
          (e.email && e.email.toLowerCase().includes(term));
        if (!matches) return false;
      }

      return true;
    });
  }, [employees, pmProjectIds, activeKpiFilter, search]);

  // Table Pagination
  const TABLE_ITEMS_PER_PAGE = 8;
  const totalTablePages = Math.max(1, Math.ceil(filteredEmployees.length / TABLE_ITEMS_PER_PAGE));

  useEffect(() => {
    if (!didMountFilterRef.current) {
      didMountFilterRef.current = true;
      return;
    }
    setTablePage(1);
  }, [search, activeKpiFilter]);

  useEffect(() => {
    if (!loading && tablePage > totalTablePages) {
      setTablePage(totalTablePages);
    }
  }, [loading, tablePage, totalTablePages]);

  useEffect(() => {
    onPersistStateRef.current?.({ search, activeKpiFilter, tablePage });
  }, [search, activeKpiFilter, tablePage]);

  const paginatedTableEmployees = useMemo(() => {
    const start = (tablePage - 1) * TABLE_ITEMS_PER_PAGE;
    return filteredEmployees.slice(start, start + TABLE_ITEMS_PER_PAGE);
  }, [filteredEmployees, tablePage]);

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header & Onboard Action */}
      <div className="jira-card p-5 flex flex-wrap items-center justify-between gap-4" style={{ background: 'var(--color-surface-solid)' }}>
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-blue-50 text-blue-600">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
              Active Workforce Directory
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-3)' }}>
              Manage contributor profiles, departmental roles, and authentication credentials
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search directory..."
              className="jira-input pr-3 text-xs w-48 sm:w-64"
              style={{ paddingLeft: '2.25rem' }}
            />
          </div>

          <button
            onClick={openOrgPoolModal}
            className="btn-primary"
          >
            <UserPlus className="w-4 h-4" />
            <span>Onboard Contributor</span>
          </button>
        </div>
      </div>

      {/* ── Workforce Summary KPIs ────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-4">
        {/* KPI 1: Total Headcount */}
        <div
          onClick={() => setActiveKpiFilter('all')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKpiFilter('all'); } }}
          className={`jira-card p-4 sm:p-4.5 rounded-2xl flex items-center gap-3.5 border shadow-sm cursor-pointer select-none transition-all ${
            activeKpiFilter === 'all'
              ? 'border-indigo-500 dark:border-indigo-400 ring-2 ring-indigo-500/25 bg-indigo-50/15 dark:bg-indigo-950/20'
              : 'border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700/80 hover:shadow-md'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title="Click to view all employees (reset filter)"
        >
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border"
            style={{
              background: 'rgba(99, 102, 241, 0.12)',
              borderColor: 'rgba(99, 102, 241, 0.25)',
              color: '#818cf8',
            }}
          >
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              <span>TOTAL HEADCOUNT</span>
              {activeKpiFilter === 'all' && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 inline-block shrink-0" title="Active Filter" />
              )}
            </div>
            <div
              className="text-2xl sm:text-3xl font-extrabold leading-tight my-0.5"
              style={{ color: 'var(--color-text-1)' }}
            >
              {totalHeadcount}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              Actual company employees
            </div>
          </div>
        </div>

        {/* KPI 2: Multi-Project Staff */}
        <div
          onClick={() => setActiveKpiFilter(prev => prev === 'multi' ? 'all' : 'multi')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKpiFilter(prev => prev === 'multi' ? 'all' : 'multi'); } }}
          className={`jira-card p-4 sm:p-4.5 rounded-2xl flex items-center gap-3.5 border shadow-sm cursor-pointer select-none transition-all ${
            activeKpiFilter === 'multi'
              ? 'border-amber-500 dark:border-amber-400 ring-2 ring-amber-500/25 bg-amber-50/15 dark:bg-amber-950/20'
              : 'border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700/80 hover:shadow-md'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeKpiFilter === 'multi' ? "Active filter. Click to reset to all employees." : "Click to filter employees working on >1 project"}
        >
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border"
            style={{
              background: 'rgba(238, 178, 13, 0.12)',
              borderColor: 'rgba(238, 178, 13, 0.3)',
              color: '#eeb20d',
            }}
          >
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              <span>MULTI-PROJECT STAFF</span>
              {activeKpiFilter === 'multi' && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block shrink-0" title="Active Filter" />
              )}
            </div>
            <div
              className="text-2xl sm:text-3xl font-extrabold leading-tight my-0.5"
              style={{ color: '#eeb20d' }}
            >
              {multiProjectStaff}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              Working on &gt;1 project
            </div>
          </div>
        </div>

        {/* KPI 3: Available / Bench */}
        <div
          onClick={() => setActiveKpiFilter(prev => prev === 'bench' ? 'all' : 'bench')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKpiFilter(prev => prev === 'bench' ? 'all' : 'bench'); } }}
          className={`jira-card p-4 sm:p-4.5 rounded-2xl flex items-center gap-3.5 border shadow-sm cursor-pointer select-none transition-all ${
            activeKpiFilter === 'bench'
              ? 'border-blue-500 dark:border-blue-400 ring-2 ring-blue-500/25 bg-blue-50/15 dark:bg-blue-950/20'
              : 'border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700/80 hover:shadow-md'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeKpiFilter === 'bench' ? "Active filter. Click to reset to all employees." : "Click to filter available / bench employees (0 projects)"}
        >
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border"
            style={{
              background: 'rgba(148, 163, 184, 0.12)',
              borderColor: 'rgba(148, 163, 184, 0.25)',
              color: 'var(--color-text-2)',
            }}
          >
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              <span>AVAILABLE / BENCH</span>
              {activeKpiFilter === 'bench' && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 inline-block shrink-0" title="Active Filter" />
              )}
            </div>
            <div
              className="text-2xl sm:text-3xl font-extrabold leading-tight my-0.5"
              style={{ color: 'var(--color-text-2)' }}
            >
              {availableMembers}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              0 assigned projects
            </div>
          </div>
        </div>

        {/* KPI 4: Full Time Contributor */}
        <div
          onClick={() => setActiveKpiFilter(prev => prev === 'fulltime' ? 'all' : 'fulltime')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKpiFilter(prev => prev === 'fulltime' ? 'all' : 'fulltime'); } }}
          className={`jira-card p-4 sm:p-4.5 rounded-2xl flex items-center gap-3.5 border shadow-sm cursor-pointer select-none transition-all ${
            activeKpiFilter === 'fulltime'
              ? 'border-blue-500 dark:border-blue-400 ring-2 ring-blue-500/25 bg-blue-50/15 dark:bg-blue-950/20'
              : 'border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700/80 hover:shadow-md'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeKpiFilter === 'fulltime' ? "Active filter. Click to reset to all employees." : "Click to filter full time contributors"}
        >
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border"
            style={{
              background: 'rgba(59, 130, 246, 0.12)',
              borderColor: 'rgba(59, 130, 246, 0.3)',
              color: '#3b82f6',
            }}
          >
            <Briefcase className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              <span>FULL TIME CONTRIBUTOR</span>
              {activeKpiFilter === 'fulltime' && (
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 inline-block shrink-0" title="Active Filter" />
              )}
            </div>
            <div
              className="text-2xl sm:text-3xl font-extrabold leading-tight my-0.5 text-blue-600 dark:text-blue-400"
            >
              {fullTimeContributors}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              Full time workforce
            </div>
          </div>
        </div>

        {/* KPI 5: Intern */}
        <div
          onClick={() => setActiveKpiFilter(prev => prev === 'intern' ? 'all' : 'intern')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKpiFilter(prev => prev === 'intern' ? 'all' : 'intern'); } }}
          className={`jira-card p-4 sm:p-4.5 rounded-2xl flex items-center gap-3.5 border shadow-sm cursor-pointer select-none transition-all ${
            activeKpiFilter === 'intern'
              ? 'border-purple-500 dark:border-purple-400 ring-2 ring-purple-500/25 bg-purple-50/15 dark:bg-purple-950/20'
              : 'border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700/80 hover:shadow-md'
          }`}
          style={{ background: 'var(--color-surface-solid)' }}
          title={activeKpiFilter === 'intern' ? "Active filter. Click to reset to all employees." : "Click to filter intern contributors"}
        >
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 border"
            style={{
              background: 'rgba(168, 85, 247, 0.12)',
              borderColor: 'rgba(168, 85, 247, 0.3)',
              color: '#a855f7',
            }}
          >
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              <span>INTERN</span>
              {activeKpiFilter === 'intern' && (
                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 inline-block shrink-0" title="Active Filter" />
              )}
            </div>
            <div
              className="text-2xl sm:text-3xl font-extrabold leading-tight my-0.5 text-purple-600 dark:text-purple-400"
            >
              {internContributors}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--color-text-3)' }}
            >
              Intern contributors
            </div>
          </div>
        </div>
      </div>

      {/* ── View Controls Bar (located just below the KPI and above the contributors) ── */}
      {!loading && employees.length > 0 && (
        <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Users className="w-4 h-4 text-slate-400" />
            <span>Contributors Directory ({filteredEmployees.length})</span>
          </div>

          <button
            type="button"
            onClick={() => {
              const nextMode = viewMode === 'grid' ? 'table' : 'grid';
              setViewMode(nextMode);
              try {
                localStorage.setItem('pmpulse_workforce_view_mode', nextMode);
              } catch (e) {
                console.error(e);
              }
            }}
            className="border rounded-md px-3.5 py-2 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 shadow-sm"
            title={`Switch to ${viewMode === 'grid' ? 'Table' : 'Grid'} View`}
          >
            {viewMode === 'grid' ? (
              <TableIcon className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            ) : (
              <LayoutGrid className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            )}
            <span>Toggle View</span>
          </button>
        </div>
      )}

      {/* Directory Content: Loading / Empty / Table / Grid */}
      {loading ? (
        <div className="py-20 text-center jira-card" style={{ background: 'var(--color-surface-solid)' }}>
          <RefreshCw className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-2" />
          <p className="text-sm" style={{ color: 'var(--color-text-3)' }}>Loading active workforce directory...</p>
        </div>
      ) : employees.length === 0 ? (
        <div className="jira-card p-10 flex flex-col items-center justify-center text-center space-y-4 rounded-xl" style={{ background: 'var(--color-surface-solid)' }}>
          <Users className="w-12 h-12 text-gray-500" />
          <div>
            <h3 className="text-xl font-bold" style={{ color: 'var(--color-text-1)' }}>0 Team Members</h3>
            <p className="text-sm mt-2 max-w-sm mx-auto" style={{ color: 'var(--color-text-3)' }}>Your workforce directory is completely clean. Start onboarding contributors to assign them to projects.</p>
          </div>
          <button
            onClick={openOrgPoolModal}
            className="btn-primary mt-4"
          >
            <UserPlus className="w-4 h-4" />
            <span>Onboard First Contributor</span>
          </button>
        </div>
      ) : filteredEmployees.length === 0 ? (
        <div className="jira-card p-10 text-center rounded-xl space-y-2" style={{ background: 'var(--color-surface-solid)', color: 'var(--color-text-3)' }}>
          <Users className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-600 mb-2" />
          <p className="text-sm font-semibold" style={{ color: 'var(--color-text-1)' }}>
            {search.trim() && activeKpiFilter !== 'all'
              ? `No employees match "${search}" in the active ${
                  activeKpiFilter === 'multi' ? 'Multi-Project Staff' :
                  activeKpiFilter === 'bench' ? 'Available / Bench' :
                  activeKpiFilter === 'fulltime' ? 'Full Time Contributor' :
                  activeKpiFilter === 'intern' ? 'Intern' :
                  'selected'
                } filter.`
              : search.trim()
              ? `No employees match "${search}".`
              : activeKpiFilter === 'bench'
              ? 'No available / bench employees found (all employees are currently assigned to active projects).'
              : activeKpiFilter === 'multi'
              ? 'No multi-project staff found (no employees are assigned to >1 project).'
              : activeKpiFilter === 'fulltime'
              ? 'No full time contributors found in the directory.'
              : activeKpiFilter === 'intern'
              ? 'No interns found in the directory.'
              : 'No employees found.'}
          </p>
          {activeKpiFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveKpiFilter('all')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 mt-2 cursor-pointer underline"
            >
              Reset filter to view all employees
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto min-h-[220px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4 min-w-[220px]">Contributor</th>
                  <th className="py-3 px-4 min-w-[170px]">Role & Type</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Projects</th>
                  <th className="py-3 px-4 text-center">Active Tasks</th>
                  <th className="py-3 px-4 text-center min-w-[140px]">Compliance</th>
                  <th className="py-3 px-4 text-right min-w-[70px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {paginatedTableEmployees.map((emp, idx) => (
                  <tr
                    key={emp.id}
                    onClick={() => setViewingProfileEmployee(emp)}
                    title={`Click to view profile for ${emp.full_name}`}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors group cursor-pointer"
                  >
                    {/* Contributor Name & Email */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                          {emp.avatar_url ? (
                            <img src={emp.avatar_url} alt={emp.full_name} className="w-full h-full object-cover" />
                          ) : (
                            emp.full_name ? emp.full_name.charAt(0).toUpperCase() : 'U'
                          )}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 dark:text-white text-xs truncate max-w-[200px] sm:max-w-xs">
                            {emp.full_name}
                          </h4>
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px] sm:max-w-xs font-mono">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{emp.email}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Role & Employment Type */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex flex-col gap-1 items-start">
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {emp.role_title}
                        </span>
                        {emp.employment_type && (
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            emp.employment_type.toLowerCase().includes('intern')
                              ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                              : 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                          }`}>
                            {emp.employment_type}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`lozenge ${
                          emp.status === 'inactive'
                            ? 'bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                            : 'lozenge-success'
                        }`}
                      >
                        {emp.status === 'inactive' ? 'Inactive' : 'Active'}
                      </span>
                    </td>

                    {/* Projects Count */}
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <span className="lozenge lozenge-default font-mono text-[11px]">
                        {getEmployeeProjectCount(emp)} Projects
                      </span>
                    </td>

                    {/* Active Tasks Count */}
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                        {getEmployeeActiveTaskCount(emp)} Tasks
                      </span>
                    </td>

                    {/* Daily Log Compliance */}
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        <span>{emp.consistency_score}%</span>
                      </div>
                    </td>

                    {/* Actions — Kebab Menu */}
                    <td
                      className="py-3 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        className="relative inline-block text-left"
                        ref={openKebabEmployeeId === emp.id ? kebabContainerRef : null}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenKebabEmployeeId(prev => prev === emp.id ? null : emp.id);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/70 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title="Actions"
                          aria-label={`Actions for ${emp.full_name}`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openKebabEmployeeId === emp.id && (
                          <div
                            className={`absolute right-0 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl py-1 text-xs z-50 animate-fade-in ${
                              idx >= paginatedTableEmployees.length - 1 && paginatedTableEmployees.length >= 2
                                ? 'bottom-full mb-1.5'
                                : 'top-full mt-1.5'
                            }`}
                          >
                            {/* 1. 360° Analysis */}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenKebabEmployeeId(null);
                                onSelectEmployee360(emp.id);
                              }}
                              className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer font-medium"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                              <span>360° Analysis</span>
                            </button>

                            {/* 2. Edit */}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenKebabEmployeeId(null);
                                setEditingContributor(emp);
                                setIsEditModalOpen(true);
                              }}
                              className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer font-medium"
                            >
                              <Edit className="w-3.5 h-3.5 text-slate-400" />
                              <span>Edit</span>
                            </button>

                            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                            {/* 3. Delete */}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenKebabEmployeeId(null);
                                setRemoveTarget({ id: emp.id, full_name: emp.full_name });
                              }}
                              className="w-full text-left px-3 py-2 flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer font-medium"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {totalTablePages > 1 && (
            <div className="py-3 px-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <div>
                Showing <span className="font-semibold text-slate-700 dark:text-slate-300">{(tablePage - 1) * TABLE_ITEMS_PER_PAGE + 1}</span> to <span className="font-semibold text-slate-700 dark:text-slate-300">{Math.min(tablePage * TABLE_ITEMS_PER_PAGE, filteredEmployees.length)}</span> of <span className="font-semibold text-slate-700 dark:text-slate-300">{filteredEmployees.length}</span> contributors
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTablePage(p => Math.max(1, p - 1))}
                  disabled={tablePage === 1}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-medium text-slate-700 dark:text-slate-300 px-1">
                  Page {tablePage} of {totalTablePages}
                </span>
                <button
                  type="button"
                  onClick={() => setTablePage(p => Math.min(totalTablePages, p + 1))}
                  disabled={tablePage === totalTablePages}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredEmployees.map(emp => (
            <div
              key={emp.id}
              onClick={() => setViewingProfileEmployee(emp)}
              title={`Click to view profile for ${emp.full_name}`}
              className="jira-card p-5 flex flex-col justify-between group transition-all cursor-pointer"
              style={{ background: 'var(--color-surface-solid)' }}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                      {emp.avatar_url ? (
                        <img src={emp.avatar_url} alt={emp.full_name} className="w-full h-full object-cover" />
                      ) : (
                        emp.full_name ? emp.full_name.charAt(0).toUpperCase() : 'U'
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                        {emp.full_name}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <p className="text-xs font-medium text-blue-600">{emp.role_title}</p>
                        {emp.employment_type && (
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                            emp.employment_type.toLowerCase().includes('intern')
                              ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                              : 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                          }`}>
                            {emp.employment_type}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`lozenge ${
                      emp.status === 'inactive'
                        ? 'bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                        : 'lozenge-success'
                    }`}
                  >
                    {emp.status === 'inactive' ? 'Inactive' : 'Active'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs p-3 rounded-lg border border-slate-200 dark:border-slate-800/80 mb-3" style={{ background: 'var(--table-th-bg)' }}>
                  <div className="flex items-center gap-2 truncate" style={{ color: 'var(--color-text-2)' }}>
                    <Mail className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                    <span className="font-mono text-[11px] truncate">{emp.email}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-200/60 dark:border-slate-800/80" style={{ color: 'var(--color-text-3)' }}>
                    <span>Projects: <b style={{ color: 'var(--color-text-1)' }}>{getEmployeeProjectCount(emp)}</b></span>
                    <span>Active Tasks: <b className="text-blue-600">{getEmployeeActiveTaskCount(emp)}</b></span>
                  </div>
                </div>

                {/* Consistency Index */}
                <div className="flex items-center justify-between p-2.5 rounded-lg border border-emerald-500/20 dark:border-emerald-500/30 text-xs mb-4" style={{ background: 'rgba(56,221,159,0.08)' }}>
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300">Daily Log Compliance:</span>
                  <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{emp.consistency_score}%</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div
                className="flex items-center gap-2 w-full"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingContributor(emp);
                    setIsEditModalOpen(true);
                  }}
                  title="Edit employee"
                  className="p-2 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 transition-colors"
                >
                  <Edit size={18} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectEmployee360(emp.id);
                  }}
                  className="btn-secondary flex-1 justify-center"
                >
                  <span>View 360° Analysis</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setRemoveTarget({ id: emp.id, full_name: emp.full_name });
                  }}
                  title="Remove employee"
                  className="flex items-center justify-center w-9 h-9 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 hover:border-red-400 transition-colors flex-shrink-0"
                  style={{ background: '#FFF5F5' }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Remove Employee Confirmation Modal */}
      {removeTarget && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen flex items-center justify-center p-4 z-[9999]"
          style={{ background: 'rgba(2, 6, 23, 0.72)', backdropFilter: 'blur(6px)' }}
          onClick={e => e.target === e.currentTarget && setRemoveTarget(null)}
        >
          <div
            className="w-full max-w-md jira-card rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30">
                  <UserMinus className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                </div>
                <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                  Remove Employee
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 p-1.5 rounded-lg transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Warning body */}
            <div className="rounded-xl p-4 mb-5 border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/35">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <p className="font-bold text-rose-700 dark:text-rose-400 mb-1">Remove from Workspace</p>
                  <p>
                    You are about to remove{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100">{removeTarget.full_name}</span>
                    {' '}from your Workforce Directory. Their task assignments, project memberships, and daily logs in your workspace will be removed, while their Organization Workforce record stays preserved for future projects.
                  </p>
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="btn-secondary cursor-pointer"
                disabled={removing}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRemoveEmployee}
                disabled={removing}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 border border-rose-600 disabled:opacity-60 transition-all cursor-pointer shadow-sm"
              >
                {removing
                  ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  : <Trash2 className="w-3.5 h-3.5" />}
                <span>{removing ? 'Removing...' : 'Yes, Remove'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Organization Workforce Contributor & Intern Selection Modal */}
      {showOrgPoolModal && (() => {
        const q = poolSearch.trim().toLowerCase();
        const filterPool = (list) => list.filter(u => {
          if (!q) return true;
          return (
            (u.full_name || '').toLowerCase().includes(q) ||
            (u.role_title || '').toLowerCase().includes(q) ||
            (u.gmail_id || u.email || '').toLowerCase().includes(q)
          );
        });
        const visibleContributors = filterPool(poolContributors);
        const visibleInterns = filterPool(poolInterns);

        const renderPoolTable = (sectionTitle, rows, iconEl) => (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-2" style={{ color: 'var(--color-text-1)' }}>
                {iconEl}
                <span>{sectionTitle} ({rows.length})</span>
              </h4>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr
                    className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                    style={{ background: 'var(--table-th-bg)' }}
                  >
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5">Designation</th>
                    <th className="px-3 py-2.5 text-right">Salary</th>
                    <th className="px-3 py-2.5">gmailId</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-5 text-center text-slate-500 dark:text-slate-400">
                        No matching records in this category.
                      </td>
                    </tr>
                  ) : (
                    rows.map(u => {
                      const isAdded = Boolean(u.is_added);
                      const isAdding = addingPoolUserId === u.id;
                      const desig = u.role_title && u.role_title.trim() ? u.role_title : 'NULL';
                      const salStr = u.salary !== null && u.salary !== undefined && u.salary !== '' && Number.isFinite(Number(u.salary))
                        ? Number(u.salary).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : 'Not set';
                      const gmailVal = u.gmail_id || u.email || '—';

                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="px-3 py-2.5 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                            {u.full_name}
                          </td>
                          <td className="px-3 py-2.5">
                            {desig === 'NULL' ? (
                              <span className="font-mono text-slate-400">NULL</span>
                            ) : (
                              <span className="text-blue-600 dark:text-blue-400 font-medium">{desig}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {salStr === 'Not set' ? (
                              <span className="text-slate-400 italic font-sans">Not set</span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{salStr}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                            {gmailVal}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {isAdded ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Added</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isAdding}
                                onClick={() => handleAddFromPool(u)}
                                className="btn-primary py-1 px-3 text-[11px] inline-flex items-center gap-1"
                              >
                                {isAdding ? <RefreshCw className="w-3 h-3 animate-spin" /> : <UserPlus className="w-3 h-3" />}
                                <span>Add</span>
                              </button>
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
        );

        return createPortal(
          <div
            className="fixed inset-0 w-screen h-screen flex items-center justify-center p-4 z-[9999]"
            style={{ background: 'rgba(9,30,66,0.65)', backdropFilter: 'blur(6px)' }}
            onClick={e => e.target === e.currentTarget && setShowOrgPoolModal(false)}
          >
            <div
              className="w-full max-w-4xl jira-card p-6 border shadow-2xl space-y-4 animate-fade-up max-h-[90vh] flex flex-col"
              style={{ background: 'var(--color-surface-solid)' }}
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700/60 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-blue-500/15 text-blue-500">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base" style={{ color: 'var(--color-text-1)' }}>
                      Onboard Contributors &amp; Interns
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Select Contributors or Interns from Organization Workforce to add to your Workforce Directory
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOrgPoolModal(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Search Bar */}
              <div className="relative shrink-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="Search by Name, Designation, or gmailId..."
                  className="jira-input w-full pr-4 py-2 text-xs"
                  style={{ paddingLeft: '2.5rem' }}
                />
              </div>

              {/* Scrollable Lists: Contributors first, Interns below */}
              <div className="space-y-5 overflow-y-auto pr-1 flex-1">
                {poolLoading ? (
                  <div className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[var(--accent-gold)]" />
                    <span className="text-xs">Loading Organization Contributors &amp; Interns...</span>
                  </div>
                ) : (
                  <>
                    {renderPoolTable(
                      'Contributors (Full Time Contributor)',
                      visibleContributors,
                      <Briefcase className="w-3.5 h-3.5 text-blue-500" />
                    )}
                    {renderPoolTable(
                      'Interns',
                      visibleInterns,
                      <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                    )}
                  </>
                )}
              </div>

              {/* Bottom Bar with Add Contributor CTA */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-3 shrink-0">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Adding a new / external contributor not listed above?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOrgPoolModal(false)}
                    className="btn-secondary"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const allowed = await verifyOrgAnalyticsAccess(user, updateUser);
                      if (!allowed) {
                        setAccessDeniedToast({
                          title: 'Access Denied by Admin',
                          message: 'New contributors from outside the organization workspace cannot be created while your organization is Inactive.',
                        });
                        return;
                      }
                      setShowOrgPoolModal(false);
                      setShowAddModal(true);
                    }}
                    className="btn-primary flex items-center gap-2"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add Contributor</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Onboard Employee Modal */}
      {showAddModal && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen flex items-center justify-center p-4 z-[9999]"
          style={{ background: 'rgba(9,30,66,0.65)', backdropFilter: 'blur(6px)' }}
          onClick={e => e.target === e.currentTarget && setShowAddModal(false)}
        >
          <div
            className="w-full max-w-xl jira-card p-6 border shadow-2xl space-y-4 animate-fade-up max-h-[92vh] overflow-y-auto"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded bg-blue-50 text-blue-600">
                  <UserPlus className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                  Onboard New Contributor
                </h3>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateEmployee} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Maya Chen"
                  className="jira-input"
                />
              </div>

              <div>
                <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Work Email / Username *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. maya.chen@pulsepm.internal"
                  className="jira-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Date of Birth *</label>
                  <input
                    type="date"
                    required
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="jira-input"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Personal GmailId *</label>
                  <input
                    type="text"
                    required
                    value={personalGmailId}
                    onChange={(e) => setPersonalGmailId(e.target.value)}
                    placeholder="e.g. maya.chen99@gmail.com"
                    className="jira-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Departmental Job Role *</label>
                <input
                  type="text"
                  required
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="e.g. Fullstack Engineer, QA Lead, UI Designer"
                  className="jira-input"
                />
              </div>

              {/* Contributor Role Type Option / Toggle Switch (Full Time Contributor / Intern / Contract/External Contributor) */}
              <div>
                <label className="block font-bold mb-1.5 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                  Role Type / Category *
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-lg border border-slate-700/50 bg-slate-900/40">
                  <button
                    type="button"
                    onClick={() => setEmploymentType('Full Time Contributor')}
                    className={`py-2 px-2.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      employmentType === 'Full Time Contributor'
                        ? 'bg-blue-600 text-white shadow-sm border border-blue-500'
                        : 'bg-transparent text-slate-400 border border-transparent hover:bg-slate-800'
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Full Time Contributor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmploymentType('Intern')}
                    className={`py-2 px-2.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      employmentType === 'Intern'
                        ? 'bg-purple-600 text-white shadow-sm border border-purple-500'
                        : 'bg-transparent text-slate-400 border border-transparent hover:bg-slate-800'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Intern</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmploymentType('Contract/External Contributor')}
                    className={`py-2 px-2.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer text-center leading-tight ${
                      employmentType === 'Contract/External Contributor'
                        ? 'bg-amber-600 text-white shadow-sm border border-amber-500'
                        : 'bg-transparent text-slate-400 border border-transparent hover:bg-slate-800'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Contract/External Contributor</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>Initial Password *</label>
                <div className="relative">
                  <Key className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="jira-input font-mono"
                    style={{ paddingLeft: '2.25rem' }}
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary"
                >
                  {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>Create Contributor Profile</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
      {/* Edit Contributor Modal Shell */}
      {isEditModalOpen && editingContributor && (
        <EditContributorModal
          data={editingContributor}
          onClose={() => {
            setIsEditModalOpen(false);
            setEditingContributor(null);
          }}
          onSaved={(updatedEmp) => {
            if (updatedEmp) {
              setEmployees(prev => prev.map(e => (e.id === updatedEmp.id ? { ...e, ...updatedEmp } : e)));
            }
            setIsEditModalOpen(false);
            setEditingContributor(null);
            fetchDirectory();
          }}
        />
      )}
      {/* Read-Only Contributor Profile Pop-up Modal */}
      {viewingProfileEmployee && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[9990] flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingProfileEmployee(null);
          }}
        >
          <div
            className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl shadow-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800"
            style={{ background: 'var(--color-bg)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <PersonalProfile
              key={viewingProfileEmployee.id}
              user={viewingProfileEmployee}
              targetUserId={viewingProfileEmployee.id}
              readOnly={true}
              isModal={true}
              onClose={() => setViewingProfileEmployee(null)}
              onBack={() => setViewingProfileEmployee(null)}
              onProfileLoaded={(freshUser) => {
                if (!freshUser?.id) return;
                setEmployees(prev => prev.map(e => (
                  e.id === freshUser.id
                    ? {
                        ...e,
                        full_name: freshUser.full_name ?? e.full_name,
                        role_title: freshUser.role_title ?? e.role_title,
                        avatar_url: freshUser.avatar_url !== undefined ? freshUser.avatar_url : e.avatar_url,
                        status: freshUser.status ?? e.status,
                        employment_type: freshUser.employment_type ?? e.employment_type,
                      }
                    : e
                )));
              }}
            />
          </div>
        </div>,
        document.body
      )}

      <AccessDeniedToast
        toast={accessDeniedToast}
        onDismiss={() => setAccessDeniedToast(null)}
        durationMs={5000}
      />
    </div>
  );
}

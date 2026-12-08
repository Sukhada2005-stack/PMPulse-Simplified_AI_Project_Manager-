import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import {
  Users,
  UserPlus,
  Search,
  RefreshCw,
  X,
  Briefcase,
  DollarSign,
  Clock,
  ShieldCheck,
  Edit2,
  Trash2,
  UserMinus,
  AlertTriangle,
  Loader2,
  Building2,
  UserCheck,
  ListFilter,
} from 'lucide-react';
import WorkforceFilterPanel, {
  EMPTY_WORKFORCE_FILTERS,
  getActiveWorkforceFilterKeys,
} from './WorkforceFilterPanel';
import PersonalProfile from './PersonalProfile';

const JOB_TYPE_SUGGESTIONS = [
  'Full Time Contributor',
  'Full Time',
  'Intern',
  'Contract',
  'Part Time',
];

const formatDateDisplay = (val) => {
  if (!val) return null;
  const str = String(val).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, y, m, d] = match;
    const dt = new Date(Number(y), Number(m) - 1, Number(d));
    if (!isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }
  const dt = new Date(str);
  return isNaN(dt.getTime()) ? str : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const toLocalIsoDate = (val) => {
  if (!val) return '';
  const raw = String(val).trim();
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const dt = new Date(isoCandidate);
  if (isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatTimestampParts = (val) => {
  if (!val) return { date: '—', time: '' };
  const raw = String(val).trim();
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const dt = new Date(isoCandidate);
  if (isNaN(dt.getTime())) return { date: raw, time: '' };
  return {
    date: dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
  };
};

const formatSalaryDisplay = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const getDesignationDisplay = (roleTitle) => {
  const clean = String(roleTitle || '').trim();
  if (!clean || clean.toUpperCase() === 'NULL') return null;
  return clean;
};

const getUserRoleMeta = (userType) => {
  const norm = String(userType || 'employee').toLowerCase();
  if (norm === 'superuser') {
    return {
      label: 'System SuperUser',
      cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30',
    };
  }
  if (norm === 'pm') {
    return {
      label: 'Project Manager',
      cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30',
    };
  }
  return {
    label: 'Contributor',
    cls: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30',
  };
};

const EMPTY_FORM = {
  full_name: '',
  dob: '',
  hometown: '',
  role_title: '',
  employment_type: 'Full Time Contributor',
  salary: '',
  gmail_id: '',
  user_type: 'employee',
  manager_id: '',
  password: 'password123',
  status: 'active',
};

export default function OrganizationWorkforce() {
  const [members, setMembers] = useState([]);
  const [summary, setSummary] = useState({ total: 0, superusers: 0, pms: 0, contributors: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'superuser' | 'pm' | 'employee'

  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const filterBtnRef = useRef(null);
  const [panelFilters, setPanelFilters] = useState(EMPTY_WORKFORCE_FILTERS);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [viewingProfileMember, setViewingProfileMember] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const fetchWorkforce = async () => {
    try {
      setLoading(true);
      const res = await api.organizationWorkforce.getAll();
      setMembers(res.members || []);
      setSummary(res.summary || {
        total: (res.members || []).length,
        superusers: (res.members || []).filter(m => m.user_type === 'superuser').length,
        pms: (res.members || []).filter(m => m.user_type === 'pm').length,
        contributors: (res.members || []).filter(m => m.user_type === 'employee').length,
      });
    } catch (err) {
      console.error('Failed to fetch organization workforce:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkforce();
  }, []);

  useEffect(() => {
    if (modalOpen || viewingProfileMember || deleteTarget) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [modalOpen, viewingProfileMember, deleteTarget]);

  const handleDeleteOrganizationMember = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.organizationWorkforce.remove(deleteTarget.id);
      if (viewingProfileMember?.id === deleteTarget.id) {
        setViewingProfileMember(null);
      }
      setDeleteTarget(null);
      await fetchWorkforce();
    } catch (err) {
      alert(`Failed to delete member: ${err.message}`);
    } finally {
      setDeleting(false);
    }
  };

  const pmOptions = useMemo(
    () => members.filter(m => m.user_type === 'pm'),
    [members]
  );

  const activePanelFilterCount = useMemo(
    () => getActiveWorkforceFilterKeys(panelFilters).length,
    [panelFilters]
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(m => {
      if (roleFilter !== 'all' && m.user_type !== roleFilter) return false;

      // 1. Designation panel filter (checkboxes + optional "Other" input)
      const hasDesigBoxes = panelFilters.designations.length > 0;
      const hasDesigOther = panelFilters.designationOtherEnabled && Boolean(panelFilters.designationOther?.trim());
      if (hasDesigBoxes || hasDesigOther) {
        const desigLabel = getDesignationDisplay(m.role_title) || 'NULL';
        const matchBox = hasDesigBoxes && panelFilters.designations.includes(desigLabel);
        const matchOther =
          hasDesigOther &&
          desigLabel.toLowerCase().includes(panelFilters.designationOther.trim().toLowerCase());
        if (!matchBox && !matchOther) return false;
      }

      // 2. HomeTown text input filter
      if (panelFilters.hometownQuery?.trim()) {
        const htVal = (m.hometown || '').trim().toLowerCase();
        if (!htVal.includes(panelFilters.hometownQuery.trim().toLowerCase())) return false;
      }

      // 3. DOB panel filter
      if (panelFilters.dob.exact || panelFilters.dob.from || panelFilters.dob.to) {
        const memberDob = m.dob ? String(m.dob).slice(0, 10) : '';
        if (!memberDob) return false;
        if (panelFilters.dob.exact && memberDob !== panelFilters.dob.exact) return false;
        if (panelFilters.dob.from && memberDob < panelFilters.dob.from) return false;
        if (panelFilters.dob.to && memberDob > panelFilters.dob.to) return false;
      }

      // 4. Salary panel filter (preset ranges, custom range, or exact value)
      if (panelFilters.salary.rangeType !== 'all') {
        const hasSalary = m.salary !== null && m.salary !== undefined && m.salary !== '' && Number.isFinite(Number(m.salary));
        if (panelFilters.salary.rangeType === 'unset') {
          if (hasSalary) return false;
        } else if (panelFilters.salary.rangeType === 'exact') {
          if (!hasSalary) return false;
          const exactVal = Number(panelFilters.salary.exact);
          if (!Number.isFinite(exactVal)) return false;
          if (Math.round(Number(m.salary) * 100) !== Math.round(exactVal * 100)) return false;
        } else {
          if (!hasSalary) return false;
          const sal = Number(m.salary);
          const min = panelFilters.salary.min === '' ? 0 : Number(panelFilters.salary.min);
          const max = panelFilters.salary.max === '' ? 999999999 : Number(panelFilters.salary.max);
          if (sal < min || sal > max) return false;
        }
      }

      // 5. Onboarded On panel filter
      if (panelFilters.onboarded.exact || panelFilters.onboarded.from || panelFilters.onboarded.to) {
        const memberOnboardDate = toLocalIsoDate(m.created_at);
        if (!memberOnboardDate) return false;
        if (panelFilters.onboarded.exact && memberOnboardDate !== panelFilters.onboarded.exact) return false;
        if (panelFilters.onboarded.from && memberOnboardDate < panelFilters.onboarded.from) return false;
        if (panelFilters.onboarded.to && memberOnboardDate > panelFilters.onboarded.to) return false;
      }

      // 6. gmailId panel filter (checkboxes or bottom search input)
      const hasGmailBoxes = panelFilters.gmailIds.length > 0;
      const hasGmailQuery = Boolean(panelFilters.gmailQuery?.trim());
      if (hasGmailBoxes || hasGmailQuery) {
        const gmailVal = (m.gmail_id || m.email || '').trim();
        const matchBox = hasGmailBoxes && panelFilters.gmailIds.includes(gmailVal);
        const matchQuery =
          hasGmailQuery &&
          gmailVal.toLowerCase().includes(panelFilters.gmailQuery.trim().toLowerCase());
        if (!matchBox && !matchQuery) return false;
      }

      if (!q) return true;
      const roleLabel = getUserRoleMeta(m.user_type).label.toLowerCase();
      return (
        (m.full_name || '').toLowerCase().includes(q) ||
        (m.hometown || '').toLowerCase().includes(q) ||
        (m.role_title || '').toLowerCase().includes(q) ||
        roleLabel.includes(q) ||
        (m.employment_type || '').toLowerCase().includes(q) ||
        (m.gmail_id || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q)
      );
    });
  }, [members, roleFilter, panelFilters, search]);

  const openAddModal = () => {
    setEditingMember(null);
    setFormError('');
    setForm({
      ...EMPTY_FORM,
      manager_id: pmOptions[0]?.id ? String(pmOptions[0].id) : '',
    });
    setModalOpen(true);
  };

  const openEditModal = (member) => {
    setEditingMember(member);
    setFormError('');
    setForm({
      full_name: member.full_name || '',
      dob: member.dob ? String(member.dob).slice(0, 10) : '',
      hometown: member.hometown || '',
      role_title: getDesignationDisplay(member.role_title) || '',
      employment_type: member.employment_type || 'Full Time Contributor',
      salary: member.salary != null ? String(member.salary) : '',
      gmail_id: member.gmail_id || member.email || '',
      user_type: member.user_type || 'employee',
      manager_id: member.manager_id != null ? String(member.manager_id) : '',
      password: '',
      status: (member.status || 'active').toLowerCase(),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const cleanName = form.full_name.trim();
    const cleanDob = form.dob.trim();
    const cleanHometown = form.hometown.trim();
    const cleanDesignation = form.role_title.trim();
    const cleanJobType = form.employment_type.trim() || 'Full Time Contributor';
    const cleanGmail = form.gmail_id.trim();
    const parsedSalary = form.salary !== '' ? Number(form.salary) : NaN;

    if (!cleanName || !cleanDob || !cleanHometown || !cleanGmail || form.salary === '') {
      setFormError('Please fill out Name, DOB, HomeTown, Job Type, Salary, and gmailId.');
      return;
    }

    if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
      setFormError('Salary must be a valid non-negative decimal value.');
      return;
    }

    if (!/^[a-zA-Z0-9._+-]+(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})?$/.test(cleanGmail)) {
      setFormError('gmailId must be alphanumeric (e.g. john.doe99 or john.doe99@gmail.com).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        full_name: cleanName,
        dob: cleanDob,
        hometown: cleanHometown,
        role_title: cleanDesignation,
        employment_type: cleanJobType,
        salary: Math.round(parsedSalary * 100) / 100,
        gmail_id: cleanGmail,
        user_type: form.user_type,
        manager_id: form.user_type === 'employee' && form.manager_id ? Number(form.manager_id) : null,
        status: form.status,
      };

      if (editingMember) {
        await api.organizationWorkforce.update(editingMember.id, payload);
      } else {
        await api.organizationWorkforce.create({
          ...payload,
          password: form.password.trim() || 'password123',
        });
      }

      setModalOpen(false);
      await fetchWorkforce();
    } catch (err) {
      setFormError(err.message || 'Failed to save organization workforce record.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header Banner */}
      <div
        className="jira-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]">
            <Building2 className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
            Organization Workforce
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={fetchWorkforce}
            disabled={loading}
            className="btn-secondary flex items-center gap-2 text-xs font-semibold"
            title="Refresh workforce records"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="btn-primary flex items-center gap-2 font-semibold"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Employee</span>
          </button>
        </div>
      </div>

      {/* Role Filter KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { id: 'all', label: 'Total Workforce', count: summary.total, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', icon: Users, canRemoveFilter: false },
          { id: 'superuser', label: 'Superusers', count: summary.superusers, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', icon: ShieldCheck, canRemoveFilter: true },
          { id: 'pm', label: 'Project Managers', count: summary.pms, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10', icon: Briefcase, canRemoveFilter: true },
          { id: 'employee', label: 'Contributors', count: summary.contributors, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500/10', icon: UserCheck, canRemoveFilter: true },
        ].map((card) => {
          const Icon = card.icon;
          const isSelected = roleFilter === card.id;
          return (
            <div
              key={card.id}
              role="button"
              tabIndex={0}
              onClick={() => setRoleFilter(card.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setRoleFilter(card.id);
                }
              }}
              className={`jira-card p-4 text-left transition-all duration-200 cursor-pointer flex flex-col justify-between ${
                isSelected
                  ? 'border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/40 shadow-md'
                  : 'hover:border-[var(--accent-gold)]/70'
              }`}
              style={{ background: 'var(--color-surface-solid)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {card.label}
                  </p>
                  <p className={`text-2xl font-bold mt-1 tabular-nums ${card.color}`}>
                    {loading ? '—' : card.count}
                  </p>
                </div>
                <div className={`p-2.5 rounded-lg ${card.bg} ${card.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>

              {card.canRemoveFilter && isSelected && (
                <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Showing only {card.label}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRoleFilter('all');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-800/40 transition-colors shadow-sm cursor-pointer shrink-0"
                    title="Remove filter and reset to Total Workforce"
                  >
                    <X size={12} />
                    <span>Remove filter</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Table Card */}
      <div
        className="jira-card p-5 space-y-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        {/* Search, Filter & Count Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap w-full sm:w-auto">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search Name, HomeTown, Designation, gmailId..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md py-2 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 transition-all text-gray-900 dark:text-slate-100 placeholder-slate-500 dark:placeholder-slate-400"
                style={{ paddingLeft: '2.5rem' }}
              />
            </div>

            {/* Anchored Two-Column Workforce Filter Panel */}
            <div className="relative">
              <button
                ref={filterBtnRef}
                type="button"
                onClick={() => setIsFilterPanelOpen(prev => !prev)}
                className={`border rounded-md px-3.5 py-2 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                  isFilterPanelOpen || activePanelFilterCount > 0
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border-slate-300 dark:border-slate-600 shadow-sm'
                    : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
                title={isFilterPanelOpen ? 'Close filters' : 'Open filter panel'}
              >
                <ListFilter className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                <span>Filter</span>
                {activePanelFilterCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center -mr-0.5">
                    {activePanelFilterCount}
                  </span>
                )}
              </button>

              <WorkforceFilterPanel
                isOpen={isFilterPanelOpen}
                onClose={() => setIsFilterPanelOpen(false)}
                filters={panelFilters}
                onChange={setPanelFilters}
                members={members}
                buttonRef={filterBtnRef}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span>
              Showing <strong style={{ color: 'var(--color-text-1)' }}>{filteredMembers.length}</strong> of {members.length} records
            </span>
          </div>
        </div>

        {/* Workforce Table (compact column widths fitted cleanly with zero horizontal scrollbar) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700/60 overflow-hidden">
          <table className="w-full table-fixed text-xs text-left border-collapse">
            <thead>
              <tr
                className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                style={{ background: 'var(--table-th-bg)' }}
              >
                <th className="px-2.5 py-3 w-[13%]">Name</th>
                <th className="px-2 py-3 w-[9%]">DOB</th>
                <th className="px-2 py-3 w-[8%]">Home Town</th>
                <th className="px-2 py-3 w-[12%]">Designation</th>
                <th className="px-2 py-3 w-[11%]">User Role</th>
                <th className="px-2 py-3 w-[13%]">Job Type</th>
                <th className="px-2 py-3 w-[8%] text-right">Salary</th>
                <th className="px-2 py-3 w-[10%]">Onboarded on</th>
                <th className="px-2 py-3 w-[10%]">gmailId</th>
                <th className="px-2 py-3 w-[6%] text-right">Act</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[var(--accent-gold)]" />
                    <span>Loading organization workforce directory...</span>
                  </td>
                </tr>
              ) : filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    No workforce records match your current filter.
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member) => {
                  const roleMeta = getUserRoleMeta(member.user_type);
                  const isSuperuserRecord = String(member.user_type || '').toLowerCase() === 'superuser';
                  const dobStr = formatDateDisplay(member.dob);
                  const designationStr = getDesignationDisplay(member.role_title);
                  const salaryStr = formatSalaryDisplay(member.salary);
                  const onboarded = formatTimestampParts(member.created_at);
                  const gmailDisplay = member.gmail_id || member.email || '—';

                  return (
                    <tr
                      key={member.id}
                      onClick={!isSuperuserRecord ? () => setViewingProfileMember(member) : undefined}
                      title={!isSuperuserRecord ? `Click to view profile for ${member.full_name}` : undefined}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        !isSuperuserRecord ? 'cursor-pointer' : ''
                      }`}
                    >
                      {/* Name (No inline role pill — role belongs in dedicated User Role column) */}
                      <td className="px-2.5 py-2.5 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-[11px] uppercase shrink-0 overflow-hidden"
                            style={{
                              background: 'rgba(245, 158, 11, 0.14)',
                              color: 'var(--accent-gold)',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                            }}
                          >
                            {member.avatar_url ? (
                              <img src={member.avatar_url} alt={member.full_name} className="w-full h-full object-cover" />
                            ) : (
                              (member.full_name || '?').trim().charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              className="font-semibold text-slate-900 dark:text-slate-100 truncate"
                              title={member.full_name}
                            >
                              {member.full_name}
                            </div>
                            {member.manager_name && member.user_type === 'employee' && (
                              <div
                                className="text-[10px] text-slate-500 dark:text-slate-400 truncate"
                                title={`Reports to: ${member.manager_name}`}
                              >
                                Mgr: {member.manager_name}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* DOB */}
                      <td className="px-2 py-2.5 align-middle font-mono text-[11px] truncate" title={dobStr || 'Not set'}>
                        {dobStr ? (
                          <span className="text-slate-700 dark:text-slate-300">{dobStr}</span>
                        ) : (
                          <span className="text-slate-400 italic font-sans">Not set</span>
                        )}
                      </td>

                      {/* HomeTown */}
                      <td className="px-2 py-2.5 align-middle text-[11px] truncate" title={member.hometown || 'Not set'}>
                        {member.hometown ? (
                          <span className="text-slate-700 dark:text-slate-300">{member.hometown}</span>
                        ) : (
                          <span className="text-slate-400 italic">Not set</span>
                        )}
                      </td>

                      {/* Designation */}
                      <td
                        className="px-2 py-2.5 align-middle text-[11px] font-semibold truncate"
                        title={designationStr || 'NULL'}
                      >
                        {designationStr ? (
                          <span className="text-blue-600 dark:text-blue-400">{designationStr}</span>
                        ) : (
                          <span className="font-mono text-slate-400">NULL</span>
                        )}
                      </td>

                      {/* User Role (plain text between Designation and Job Type) */}
                      <td className="px-2 py-2.5 align-middle text-[11px] font-medium text-slate-700 dark:text-slate-200 leading-snug whitespace-normal">
                        {roleMeta.label}
                      </td>

                      {/* Job Type (plain text without badge wrapper) */}
                      <td className="px-2 py-2.5 align-middle text-[11px] font-medium text-slate-700 dark:text-slate-300 leading-snug whitespace-normal">
                        {member.employment_type || 'Full Time Contributor'}
                      </td>

                      {/* Salary */}
                      <td className="px-2 py-2.5 align-middle text-right font-mono text-[11px] font-semibold tabular-nums truncate" title={salaryStr || 'Not set'}>
                        {salaryStr !== null ? (
                          <span className="text-emerald-600 dark:text-emerald-400">{salaryStr}</span>
                        ) : (
                          <span className="text-slate-400 italic font-sans font-normal">Not set</span>
                        )}
                      </td>

                      {/* Onboarded on */}
                      <td
                        className="px-2 py-2.5 align-middle font-mono text-[10px] text-slate-600 dark:text-slate-300 leading-tight"
                        title={`${onboarded.date} ${onboarded.time}`.trim()}
                      >
                        <div>{onboarded.date}</div>
                        {onboarded.time && <div className="text-slate-400">{onboarded.time}</div>}
                      </td>

                      {/* gmailId */}
                      <td className="px-2 py-2.5 align-middle font-mono text-[11px] truncate" title={gmailDisplay}>
                        <span className="text-slate-700 dark:text-slate-300">{gmailDisplay}</span>
                      </td>

                      {/* Action */}
                      <td
                        className="px-2 py-2.5 align-middle text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(member);
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent-gold)] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            title={`Edit details for ${member.full_name}`}
                            aria-label={`Edit ${member.full_name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {!isSuperuserRecord && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(member);
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                              title={`Permanently delete ${member.full_name} from organization`}
                              aria-label={`Delete ${member.full_name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Portal Add / Edit Organization Employee Modal directly to document.body so it always centers in viewport */}
      {modalOpen && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => e.target === e.currentTarget && setModalOpen(false)}
        >
          <div
            className="jira-card w-full max-w-2xl p-6 space-y-5 relative shadow-2xl border max-h-[90vh] overflow-y-auto"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-700/50 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]">
                  {editingMember ? <Edit2 className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                </div>
                <div>
                  <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-1)' }}>
                    {editingMember ? `Edit Member — ${editingMember.full_name}` : 'Add New Employee'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Synchronized directly with the database users table
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-md transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Name */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Priya Kulkarni"
                    value={form.full_name}
                    onChange={(e) => setForm(prev => ({ ...prev, full_name: e.target.value }))}
                    className="jira-input w-full"
                  />
                </div>

                {/* DOB */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    DOB (Date of Birth) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.dob}
                    onChange={(e) => setForm(prev => ({ ...prev, dob: e.target.value }))}
                    className="jira-input w-full"
                  />
                </div>

                {/* HomeTown */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    HomeTown <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Pune"
                    value={form.hometown}
                    onChange={(e) => setForm(prev => ({ ...prev, hometown: e.target.value }))}
                    className="jira-input w-full"
                  />
                </div>

                {/* Designation */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    Designation
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Senior Backend Developer"
                    value={form.role_title}
                    onChange={(e) => setForm(prev => ({ ...prev, role_title: e.target.value }))}
                    className="jira-input w-full"
                  />
                </div>

                {/* Job Type */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    Job Type <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="org-job-type-options"
                    required
                    placeholder="e.g., Full Time Contributor, Intern"
                    value={form.employment_type}
                    onChange={(e) => setForm(prev => ({ ...prev, employment_type: e.target.value }))}
                    className="jira-input w-full"
                  />
                  <datalist id="org-job-type-options">
                    {JOB_TYPE_SUGGESTIONS.map(opt => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>

                {/* Salary */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    Salary (Decimal) <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="e.g., 75000.00"
                      value={form.salary}
                      onChange={(e) => setForm(prev => ({ ...prev, salary: e.target.value }))}
                      className="jira-input w-full font-mono"
                      style={{ paddingLeft: '2.25rem' }}
                    />
                  </div>
                </div>

                {/* gmailId */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    gmailId (Alphanumeric) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., priya.k2026@gmail.com"
                    value={form.gmail_id}
                    onChange={(e) => setForm(prev => ({ ...prev, gmail_id: e.target.value }))}
                    className="jira-input w-full font-mono"
                  />
                </div>

                {/* User Role */}
                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    User Role <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={form.user_type}
                    onChange={(e) => setForm(prev => ({ ...prev, user_type: e.target.value }))}
                    className="jira-input w-full"
                  >
                    <option value="employee">Contributor</option>
                    <option value="pm">Project Manager</option>
                    <option value="superuser">System SuperUser</option>
                  </select>
                </div>

                {/* Reporting Manager (for Contributors) */}
                {form.user_type === 'employee' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                      Reporting Project Manager
                    </label>
                    <select
                      value={form.manager_id}
                      onChange={(e) => setForm(prev => ({ ...prev, manager_id: e.target.value }))}
                      className="jira-input w-full"
                    >
                      <option value="">Unassigned (No PM selected)</option>
                      {pmOptions.map(pm => (
                        <option key={pm.id} value={String(pm.id)}>
                          {pm.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Initial Password on Creation OR Account Status on Edit */}
                {!editingMember ? (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                      Initial Login Password
                    </label>
                    <input
                      type="text"
                      placeholder="password123"
                      value={form.password}
                      onChange={(e) => setForm(prev => ({ ...prev, password: e.target.value }))}
                      className="jira-input w-full font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                      Account Status
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm(prev => ({ ...prev, status: e.target.value }))}
                      className="jira-input w-full"
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Onboarded on timestamp note */}
              <div
                className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs"
                style={{
                  background: 'var(--color-neutral-bg)',
                  borderColor: 'var(--color-border)',
                  color: 'var(--color-text-2)',
                }}
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <Clock className="w-4 h-4 text-[var(--accent-gold)]" />
                  <span>Onboarded on</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {editingMember
                    ? `${formatTimestampParts(editingMember.created_at).date} ${formatTimestampParts(editingMember.created_at).time}`
                    : 'Auto-captured on save (Current Timestamp)'}
                </span>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary flex items-center gap-2 font-semibold"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submitting
                      ? 'Saving...'
                      : (editingMember ? 'Save Changes' : 'Add Employee')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Read-Only Personal Profile Pop-up Modal */}
      {viewingProfileMember && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen z-[9990] flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingProfileMember(null);
          }}
        >
          <div
            className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl shadow-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800"
            style={{ background: 'var(--color-bg)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <PersonalProfile
              key={viewingProfileMember.id}
              user={viewingProfileMember}
              targetUserId={viewingProfileMember.id}
              readOnly={true}
              isModal={true}
              onClose={() => setViewingProfileMember(null)}
              onBack={() => setViewingProfileMember(null)}
              onProfileLoaded={(freshUser) => {
                if (!freshUser?.id) return;
                setMembers(prev => prev.map(m => (
                  m.id === freshUser.id
                    ? {
                        ...m,
                        full_name: freshUser.full_name ?? m.full_name,
                        role_title: freshUser.role_title ?? m.role_title,
                        avatar_url: freshUser.avatar_url !== undefined ? freshUser.avatar_url : m.avatar_url,
                        status: freshUser.status ?? m.status,
                        employment_type: freshUser.employment_type ?? m.employment_type,
                      }
                    : m
                )));
              }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Superuser Permanent Delete Confirmation Modal */}
      {deleteTarget && createPortal(
        <div
          className="fixed inset-0 w-screen h-screen flex items-center justify-center p-4 z-[9999]"
          style={{ background: 'rgba(2, 6, 23, 0.72)', backdropFilter: 'blur(6px)' }}
          onClick={(e) => e.target === e.currentTarget && !deleting && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md jira-card rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-200 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30">
                  <UserMinus className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                </div>
                <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                  Delete From Organization
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 p-1.5 rounded-lg transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl p-4 mb-5 border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/35">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <p className="font-bold text-rose-700 dark:text-rose-400 mb-1">This action is irreversible.</p>
                  <p>
                    You are about to permanently remove{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100">{deleteTarget.full_name}</span>
                    {' '}from the organization database. All their user credentials, daily logs, task assignments, and project memberships across all workspaces will be deleted.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteOrganizationMember}
                disabled={deleting}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 border border-rose-600 disabled:opacity-60 transition-all cursor-pointer shadow-sm"
              >
                {deleting
                  ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  : <Trash2 className="w-3.5 h-3.5" />}
                <span>{deleting ? 'Deleting...' : 'Yes, Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

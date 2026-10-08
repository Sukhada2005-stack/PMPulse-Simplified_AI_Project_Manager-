import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import {
  FolderPlus,
  FolderEdit,
  CheckSquare,
  Calendar,
  Users,
  X,
  RefreshCw,
} from 'lucide-react';

/* ── Shared Design Tokens ───────────────────────────────────────────── */
const DARK_BG       = 'var(--color-surface-solid)';
const DARK_CARD     = 'var(--table-th-bg)';
const BORDER        = 'rgba(255,255,255,0.08)';
const BORDER_FOCUS  = '#eeb20d';
const TEXT_PRIMARY  = 'var(--color-text-1)';
const TEXT_MUTED    = 'var(--color-text-2)';
const TEXT_LABEL    = 'var(--color-text-3)';
const GOLD          = '#eeb20d';

const fieldLabel = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: TEXT_MUTED,
  marginBottom: 6,
};

const PRIORITY_LEVELS = [
  { value: 'Critical', label: 'Critical', icon: '⚡', iconClass: 'text-amber-500', subtext: 'Immediate focus' },
  { value: 'High', label: 'High', icon: '🔥', iconClass: '', subtext: 'Top priority' },
  { value: 'Medium', label: 'Medium', icon: null, iconClass: '', subtext: 'Standard track' },
  { value: 'Low', label: 'Low', icon: null, iconClass: '', subtext: 'Low urgency' },
];

export const PROJECT_CATEGORIES = [
  { value: 'Finance', label: 'Finance', icon: '💳' },
  { value: 'Sports', label: 'Sports', icon: '⚽' },
  { value: 'Marketing', label: 'Marketing', icon: '📢' },
  { value: 'Business', label: 'Business', icon: '💼' },
  { value: 'Medical', label: 'Medical', icon: '🏥' },
  { value: 'Sales', label: 'Sales', icon: '📈' },
  { value: 'Customer Services', label: 'Customer Services', icon: '🎧' },
  { value: 'Data Science', label: 'Data Science', icon: '📊' },
  { value: 'AI/ML', label: 'AI/ML', icon: '🤖' },
  { value: 'Neural Network', label: 'Neural Network', icon: '🧠' },
  { value: 'Other', label: 'Other', icon: '📁' },
];

const inputStyle = {
  width: '100%',
  padding: '8px 12px',
  border: `1.5px solid ${BORDER}`,
  borderRadius: 6,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: TEXT_PRIMARY,
  background: DARK_BG,
  outline: 'none',
  transition: 'border-color 0.15s, box-shadow 0.15s',
  boxSizing: 'border-box',
};

const inputFocusStyle = {
  borderColor: BORDER_FOCUS,
  boxShadow: `0 0 0 2px rgba(238,178,13,0.15)`,
};

/* ── Shared Sub-components ──────────────────────────────────────────── */
function JiraInput({ type = 'text', value, onChange, placeholder, required, style }) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      required={required}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{ ...inputStyle, ...(focused ? inputFocusStyle : {}), ...style }}
    />
  );
}

function JiraTextarea({ value, onChange, placeholder, rows = 3 }) {
  const [focused, setFocused] = useState(false);
  return (
    <textarea
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      rows={rows}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{ ...inputStyle, ...(focused ? inputFocusStyle : {}), resize: 'vertical', lineHeight: 1.5 }}
    />
  );
}

function JiraSelect({ value, onChange, children, style, ...props }) {
  const [focused, setFocused] = useState(false);
  return (
    <select
      value={value}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      {...props}
      style={{
        ...inputStyle,
        ...(focused ? inputFocusStyle : {}),
        cursor: 'pointer',
        appearance: 'none',
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238e8b85' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 12px center',
        paddingRight: 32,
        ...style,
      }}
    >
      {children}
    </select>
  );
}

/* Overlay wrapper shared by both modals */
function ModalOverlay({ onClose, children }) {
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 overflow-y-auto"
      style={{
        background: 'rgba(0,0,0,0.70)',
        backdropFilter: 'blur(6px)',
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
      }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className="relative w-full max-w-lg rounded-xl border overflow-hidden flex flex-col max-h-[90vh] z-[10000]"
        style={{
          background: DARK_BG,
          border: `1px solid ${BORDER}`,
          boxShadow: '0 24px 80px rgba(0,0,0,0.55)',
          margin: 'auto',
        }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

/* ── New Project Modal ──────────────────────────────────────────────── */
export function NewProjectModal({ onClose, onSuccess }) {
  const [title, setTitle]                         = useState('');
  const [description, setDescription]             = useState('');
  const [category, setCategory]                   = useState('AI/ML');
  const [customCategory, setCustomCategory]       = useState('');
  const [startDate, setStartDate]                 = useState('2026-09-01');
  const [endDate, setEndDate]                     = useState('2026-09-10');
  const [priority, setPriority]                   = useState('High');
  const [employees, setEmployees]                 = useState([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [submitting, setSubmitting]               = useState(false);

  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);

    api.employees.getAll()
      .then(res => setEmployees(res.employees || []))
      .catch(console.error);

    return () => {
      document.body.style.overflow = orig || '';
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const toggleMember = id =>
    setSelectedMemberIds(prev =>
      prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
    );

  const handleSubmit = async e => {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate) {
      alert('Please enter a project title and timeline dates.');
      return;
    }
    const finalCategory = category === 'Other' && customCategory.trim() ? customCategory.trim() : category;
    setSubmitting(true);
    try {
      await api.projects.create({
        title,
        description,
        category: finalCategory,
        start_date: startDate,
        end_date: endDate,
        member_ids: selectedMemberIds,
        priority
      });
      window.dispatchEvent(new CustomEvent('pmpulse_projects_updated'));
      alert(`Project "${title}" created successfully!`);
      onSuccess(); onClose();
    } catch (err) {
      alert(`Failed to create project: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-4 flex-shrink-0"
        style={{ borderBottom: `1px solid ${BORDER}`, background: DARK_CARD }}
      >
        <div className="flex items-center gap-3">
          <div
            className="p-2.5 rounded-lg flex items-center justify-center"
            style={{ background: 'rgba(59,130,246,0.18)', border: '1px solid rgba(59,130,246,0.3)' }}
          >
            <FolderPlus size={18} color="#60a5fa" />
          </div>
          <div>
            <h3 className="text-base font-bold leading-tight" style={{ color: TEXT_PRIMARY }}>
              Initialize Project Container
            </h3>
            <p className="text-xs mt-0.5" style={{ color: TEXT_MUTED }}>
              Provision a new project workspace
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg transition-colors"
          style={{ color: TEXT_MUTED }}
          onMouseEnter={e => { e.currentTarget.style.background = DARK_CARD; e.currentTarget.style.color = TEXT_PRIMARY; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = TEXT_MUTED; }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Form Body */}
      <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
        <div className="p-6 space-y-4 overflow-y-auto flex-1">

          <div>
            <label style={fieldLabel}>Project Title *</label>
            <JiraInput
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Next-Gen Mobile Checkout Experience"
              required
            />
          </div>

          <div>
            <label style={fieldLabel}>High-Level Description &amp; Scope</label>
            <JiraTextarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Core goals, client specs, and deliverable targets..."
              rows={3}
            />
          </div>

          {/* Project Category */}
          <div>
            <label style={fieldLabel}>Project Category</label>
            <JiraSelect
              value={category}
              onChange={e => setCategory(e.target.value)}
            >
              {PROJECT_CATEGORIES.map(cat => (
                <option key={cat.value} value={cat.value} style={{ background: DARK_BG, color: TEXT_PRIMARY }}>
                  {cat.icon ? `${cat.icon}  ` : ''}{cat.label}
                </option>
              ))}
            </JiraSelect>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {PROJECT_CATEGORIES.map(cat => {
                const isSel = category === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategory(cat.value)}
                    className={`text-[11px] px-2.5 py-1 rounded-md transition-all font-medium flex items-center gap-1 cursor-pointer select-none ${
                      isSel
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 font-semibold shadow-xs'
                        : 'bg-slate-800/60 text-slate-400 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
            {category === 'Other' && (
              <div className="mt-2">
                <JiraInput
                  value={customCategory}
                  onChange={e => setCustomCategory(e.target.value)}
                  placeholder="Specify custom project category..."
                  required
                />
              </div>
            )}
          </div>

          {/* Project Priority Level */}
          <div>
            <label
              className="block text-[11px] font-bold uppercase tracking-wider mb-2 font-mono"
              style={{ color: TEXT_MUTED }}
            >
              PROJECT PRIORITY LEVEL
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PRIORITY_LEVELS.map(opt => {
                const isSel = priority === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPriority(opt.value)}
                    className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-2xl transition-all text-center cursor-pointer ${
                      isSel
                        ? 'border-2 border-indigo-500/90 bg-indigo-950/40 shadow-sm'
                        : 'border border-slate-800/80 bg-slate-900/50 hover:border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      {opt.icon && <span className={opt.iconClass}>{opt.icon}</span>}
                      <span className={isSel ? 'text-indigo-400 font-bold' : 'text-slate-200'}>
                        {opt.label}
                      </span>
                    </div>
                    <span className={`text-[10px] mt-0.5 ${isSel ? 'text-slate-200 font-medium' : 'text-slate-400'}`}>
                      {opt.subtext}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timeline box */}
          <div
            className="p-3.5 rounded-lg space-y-2.5"
            style={{ background: DARK_CARD, border: `1px solid ${BORDER}` }}
          >
            <div
              className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5"
              style={{ color: GOLD }}
            >
              <Calendar size={13} color={GOLD} />
              <span>Project Timeline (Required)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  Start Date
                </label>
                <JiraInput
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  required
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  End Date
                </label>
                <JiraInput
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  required
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
            </div>
          </div>

          {/* Member selection */}
          <div>
            <label style={{ ...fieldLabel, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={13} color={GOLD} />
              Allocate Team Members from Active Directory
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {employees.map(emp => {
                const isSel = selectedMemberIds.includes(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => toggleMember(emp.id)}
                    className="flex items-center gap-2.5 p-2 rounded-lg cursor-pointer transition-all"
                    style={{
                      background: isSel ? 'rgba(238,178,13,0.10)' : DARK_CARD,
                      border: `1px solid ${isSel ? 'rgba(238,178,13,0.45)' : BORDER}`,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => {}}
                      className="cursor-pointer flex-shrink-0"
                      style={{ accentColor: GOLD }}
                    />
                    <img
                      src={emp.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emp.full_name}`}
                      alt={emp.full_name}
                      className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                      style={{ border: `1px solid ${BORDER}` }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" style={{ color: TEXT_PRIMARY }}>
                        {emp.full_name}
                      </div>
                      <div className="text-[10px] truncate" style={{ color: TEXT_MUTED }}>
                        {emp.role_title}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2.5 px-6 py-3.5 flex-shrink-0"
          style={{ borderTop: `1px solid ${BORDER}`, background: DARK_CARD }}
        >
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary text-xs">
            {submitting ? <RefreshCw size={13} className="animate-spin" /> : <FolderPlus size={13} />}
            <span>Create Project</span>
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
}

/* ── Edit Project Modal ─────────────────────────────────────────────── */
export function EditProjectModal({ project, onClose, onSuccess }) {
  if (!project) return null;

  const [title, setTitle]                         = useState(project.title || project.name || '');
  const [description, setDescription]             = useState(project.description || '');
  const [status, setStatus]                       = useState(project.status ? String(project.status).toLowerCase() : 'active');
  const [category, setCategory]                   = useState(() => {
    if (!project.category) return 'AI/ML';
    const found = PROJECT_CATEGORIES.some(c => c.value === project.category);
    return found ? project.category : 'Other';
  });
  const [customCategory, setCustomCategory]       = useState(() => {
    if (!project.category) return '';
    const found = PROJECT_CATEGORIES.some(c => c.value === project.category);
    return found ? '' : project.category;
  });
  const [startDate, setStartDate]                 = useState(() => {
    if (project.start_date) return String(project.start_date).split('T')[0];
    return '';
  });
  const [endDate, setEndDate]                     = useState(() => {
    const d = project.end_date || project.deadline || project.target_date;
    if (d) return String(d).split('T')[0];
    return '';
  });
  const [priority, setPriority]                   = useState(project.priority || 'Medium');
  const [employees, setEmployees]                 = useState([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState(() => {
    if (Array.isArray(project.members)) {
      return project.members.map(m => m.id || m.user_id).filter(Boolean);
    }
    return [];
  });
  const [submitting, setSubmitting]               = useState(false);

  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);

    // Fetch all active employees
    api.employees.getAll()
      .then(res => setEmployees(res.employees || []))
      .catch(console.error);

    // Fetch the latest full project data including current members from backend
    if (project.id) {
      api.projects.getById(project.id)
        .then(res => {
          if (res?.project) {
            const p = res.project;
            if (p.members && Array.isArray(p.members)) {
              setSelectedMemberIds(p.members.map(m => m.id || m.user_id).filter(Boolean));
            }
            if (p.title) setTitle(p.title);
            if (p.description !== undefined) setDescription(p.description || '');
            if (p.start_date) setStartDate(String(p.start_date).split('T')[0]);
            if (p.end_date) setEndDate(String(p.end_date).split('T')[0]);
            if (p.status) setStatus(String(p.status).toLowerCase());
            if (p.priority) setPriority(p.priority);
            if (p.category) {
              const found = PROJECT_CATEGORIES.some(c => c.value === p.category);
              if (found) {
                setCategory(p.category);
                setCustomCategory('');
              } else {
                setCategory('Other');
                setCustomCategory(p.category);
              }
            }
          }
        })
        .catch(console.error);
    }

    return () => {
      document.body.style.overflow = orig || '';
      window.removeEventListener('keydown', onKey);
    };
  }, [project.id, onClose]);

  const toggleMember = id =>
    setSelectedMemberIds(prev =>
      prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
    );

  const handleSubmit = async e => {
    e.preventDefault();
    if (!title.trim()) {
      alert('Please enter a project title.');
      return;
    }
    const finalCategory = category === 'Other' && customCategory.trim() ? customCategory.trim() : category;
    setSubmitting(true);
    try {
      await api.projects.update(project.id, {
        title: title.trim(),
        description,
        status,
        category: finalCategory,
        start_date: startDate || null,
        end_date: endDate || null,
        member_ids: selectedMemberIds,
        priority
      });
      window.dispatchEvent(new CustomEvent('pmpulse_projects_updated'));
      window.dispatchEvent(new CustomEvent('pmpulse_workspaceTasks_updated'));
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      alert(`Failed to update project: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-4 flex-shrink-0"
        style={{ borderBottom: `1px solid ${BORDER}`, background: DARK_CARD }}
      >
        <div className="flex items-center gap-3">
          <div
            className="p-2.5 rounded-lg flex items-center justify-center"
            style={{ background: 'rgba(238,178,13,0.18)', border: '1px solid rgba(238,178,13,0.3)' }}
          >
            <FolderEdit size={18} color="#eeb20d" />
          </div>
          <div>
            <h3 className="text-base font-bold leading-tight" style={{ color: TEXT_PRIMARY }}>
              Edit Project Details
            </h3>
            <p className="text-xs mt-0.5" style={{ color: TEXT_MUTED }}>
              Update settings, lifecycle status, and team allocation
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg transition-colors"
          style={{ color: TEXT_MUTED }}
          onMouseEnter={e => { e.currentTarget.style.background = DARK_CARD; e.currentTarget.style.color = TEXT_PRIMARY; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = TEXT_MUTED; }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Form Body */}
      <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
        <div className="p-6 space-y-4 overflow-y-auto flex-1">

          {/* Title */}
          <div>
            <label style={fieldLabel}>Project Title *</label>
            <JiraInput
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Next-Gen Mobile Checkout Experience"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label style={fieldLabel}>High-Level Description &amp; Scope</label>
            <JiraTextarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Core goals, client specs, and deliverable targets..."
              rows={3}
            />
          </div>

          {/* Status */}
          <div>
            <label style={fieldLabel}>Project Lifecycle Status</label>
            <JiraSelect
              value={status}
              onChange={e => setStatus(e.target.value)}
            >
              <option value="active" style={{ background: DARK_BG, color: TEXT_PRIMARY }}>🟢 Active</option>
              <option value="in-review" style={{ background: DARK_BG, color: TEXT_PRIMARY }}>🟡 In Review</option>
              <option value="completed" style={{ background: DARK_BG, color: TEXT_PRIMARY }}>🔵 Completed</option>
              <option value="archived" style={{ background: DARK_BG, color: TEXT_PRIMARY }}>⚪ Archived</option>
            </JiraSelect>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[
                { value: 'active', label: 'Active', badge: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' },
                { value: 'in-review', label: 'In Review', badge: 'bg-amber-500/20 text-amber-400 border-amber-500/40' },
                { value: 'completed', label: 'Completed', badge: 'bg-sky-500/20 text-sky-400 border-sky-500/40' },
                { value: 'archived', label: 'Archived', badge: 'bg-slate-700/60 text-slate-300 border-slate-600/50' },
              ].map(s => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setStatus(s.value)}
                  className={`text-[11px] px-2.5 py-1 rounded-md transition-all font-medium flex items-center gap-1 cursor-pointer select-none ${
                    status === s.value
                      ? `${s.badge} font-semibold shadow-xs border`
                      : 'bg-slate-800/60 text-slate-400 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Project Category */}
          <div>
            <label style={fieldLabel}>Project Category</label>
            <JiraSelect
              value={category}
              onChange={e => setCategory(e.target.value)}
            >
              {PROJECT_CATEGORIES.map(cat => (
                <option key={cat.value} value={cat.value} style={{ background: DARK_BG, color: TEXT_PRIMARY }}>
                  {cat.icon ? `${cat.icon}  ` : ''}{cat.label}
                </option>
              ))}
            </JiraSelect>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {PROJECT_CATEGORIES.map(cat => {
                const isSel = category === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategory(cat.value)}
                    className={`text-[11px] px-2.5 py-1 rounded-md transition-all font-medium flex items-center gap-1 cursor-pointer select-none ${
                      isSel
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 font-semibold shadow-xs'
                        : 'bg-slate-800/60 text-slate-400 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
            {category === 'Other' && (
              <div className="mt-2">
                <JiraInput
                  value={customCategory}
                  onChange={e => setCustomCategory(e.target.value)}
                  placeholder="Specify custom project category..."
                  required
                />
              </div>
            )}
          </div>

          {/* Project Priority Level */}
          <div>
            <label
              className="block text-[11px] font-bold uppercase tracking-wider mb-2 font-mono"
              style={{ color: TEXT_MUTED }}
            >
              PROJECT PRIORITY LEVEL
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PRIORITY_LEVELS.map(opt => {
                const isSel = priority === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPriority(opt.value)}
                    className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-2xl transition-all text-center cursor-pointer ${
                      isSel
                        ? 'border-2 border-indigo-500/90 bg-indigo-950/40 shadow-sm'
                        : 'border border-slate-800/80 bg-slate-900/50 hover:border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      {opt.icon && <span className={opt.iconClass}>{opt.icon}</span>}
                      <span className={isSel ? 'text-indigo-400 font-bold' : 'text-slate-200'}>
                        {opt.label}
                      </span>
                    </div>
                    <span className={`text-[10px] mt-0.5 ${isSel ? 'text-slate-200 font-medium' : 'text-slate-400'}`}>
                      {opt.subtext}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timeline box */}
          <div
            className="p-3.5 rounded-lg space-y-2.5"
            style={{ background: DARK_CARD, border: `1px solid ${BORDER}` }}
          >
            <div
              className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5"
              style={{ color: GOLD }}
            >
              <Calendar size={13} color={GOLD} />
              <span>Project Timeline</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  Start Date
                </label>
                <JiraInput
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  End Date / Deadline
                </label>
                <JiraInput
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
            </div>
          </div>

          {/* Member selection */}
          <div>
            <label style={{ ...fieldLabel, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={13} color={GOLD} />
              Allocate Team Members ({selectedMemberIds.length} Selected)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {employees.map(emp => {
                const isSel = selectedMemberIds.includes(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => toggleMember(emp.id)}
                    className="flex items-center gap-2.5 p-2 rounded-lg cursor-pointer transition-all"
                    style={{
                      background: isSel ? 'rgba(238,178,13,0.10)' : DARK_CARD,
                      border: `1px solid ${isSel ? 'rgba(238,178,13,0.45)' : BORDER}`,
                    }}
                  >
                    <div
                      className="w-4 h-4 rounded flex items-center justify-center flex-shrink-0 transition-colors"
                      style={{
                        background: isSel ? GOLD : 'transparent',
                        border: isSel ? `1px solid ${GOLD}` : `1.5px solid ${BORDER}`,
                      }}
                    >
                      {isSel && <CheckSquare size={11} color="#000" />}
                    </div>
                    <img
                      src={emp.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emp.full_name}`}
                      alt={emp.full_name}
                      className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                      style={{ border: `1px solid ${BORDER}` }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" style={{ color: TEXT_PRIMARY }}>
                        {emp.full_name}
                      </div>
                      <div className="text-[10px] truncate" style={{ color: TEXT_MUTED }}>
                        {emp.role_title}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2.5 px-6 py-3.5 flex-shrink-0"
          style={{ borderTop: `1px solid ${BORDER}`, background: DARK_CARD }}
        >
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary text-xs">
            {submitting ? <RefreshCw size={13} className="animate-spin" /> : <CheckSquare size={13} />}
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
}

/* ── New Task Modal ─────────────────────────────────────────────────── */
export function NewTaskModal({ projectId, projects = [], onClose, onSuccess }) {
  const [targetProjectId, setTargetProjectId]       = useState(projectId || (projects[0]?.id || ''));
  const [title, setTitle]                           = useState('');
  const [description, setDescription]               = useState('');
  const [startDate, setStartDate]                   = useState('2026-09-01');
  const [endDate, setEndDate]                       = useState('2026-09-10');
  const [employees, setEmployees]                   = useState([]);
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState([]);
  const [submitting, setSubmitting]                 = useState(false);

  useEffect(() => {
    if (projectId) setTargetProjectId(projectId);
    else if (projects?.length > 0 && !targetProjectId) setTargetProjectId(projects[0].id);
  }, [projectId, projects]);

  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = orig || '';
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const current = projects.find(p => p.id === targetProjectId);
    const emps = current?.members || [];
    setEmployees(emps);
    setSelectedAssigneeIds(prev => {
      const valid = prev.filter(id => emps.some(e => e.id === id));
      return emps.length > 0 && valid.length === 0 ? [emps[0].id] : valid;
    });
  }, [targetProjectId, projects]);

  const toggleAssignee = id =>
    setSelectedAssigneeIds(prev =>
      prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
    );

  const handleSubmit = async e => {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate || !targetProjectId) {
      alert('Please fill out all task details and date ranges.');
      return;
    }
    setSubmitting(true);
    try {
      await api.projects.createTask(targetProjectId, {
        title, description,
        start_date: startDate, end_date: endDate,
        assignee_ids: selectedAssigneeIds,
      });
      alert(`Task "${title}" provisioned successfully with scheduled active dates!`);
      onSuccess(); onClose();
    } catch (err) {
      alert(`Failed to provision task: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-4 flex-shrink-0"
        style={{ borderBottom: `1px solid ${BORDER}`, background: DARK_CARD }}
      >
        <div className="flex items-center gap-3">
          <div
            className="p-2.5 rounded-lg flex items-center justify-center"
            style={{ background: 'rgba(56,221,159,0.15)', border: '1px solid rgba(56,221,159,0.3)' }}
          >
            <CheckSquare size={18} color="#38dd9f" />
          </div>
          <div>
            <h3 className="text-base font-bold leading-tight" style={{ color: TEXT_PRIMARY }}>
              Provision Actionable Deliverable
            </h3>
            <p className="text-xs mt-0.5" style={{ color: TEXT_MUTED }}>
              Schedule a task with specifications and date window
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg transition-colors"
          style={{ color: TEXT_MUTED }}
          onMouseEnter={e => { e.currentTarget.style.background = DARK_CARD; e.currentTarget.style.color = TEXT_PRIMARY; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = TEXT_MUTED; }}
        >
          <X size={18} />
        </button>
      </div>

      {/* Form Body */}
      <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
        <div className="p-6 space-y-4 overflow-y-auto flex-1">

          <div>
            <label style={fieldLabel}>Target Project *</label>
            <JiraSelect
              value={targetProjectId}
              onChange={e => setTargetProjectId(parseInt(e.target.value, 10))}
            >
              {projects.map(p => (
                <option key={p.id} value={p.id} style={{ background: DARK_BG, color: TEXT_PRIMARY }}>
                  📁 {p.title}
                </option>
              ))}
            </JiraSelect>
          </div>

          <div>
            <label style={fieldLabel}>Deliverable / Task Title *</label>
            <JiraInput
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Integrate Razorpay Webhook Handlers & Idempotency"
              required
            />
          </div>

          <div>
            <label style={fieldLabel}>Specifications &amp; Deliverable Context</label>
            <JiraTextarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Deliverable milestones, APIs, requirements, and acceptance criteria..."
              rows={3}
            />
          </div>

          {/* Date Range Box */}
          <div
            className="p-3.5 rounded-lg space-y-2.5"
            style={{ background: DARK_CARD, border: `1px solid ${BORDER}` }}
          >
            <div
              className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5"
              style={{ color: GOLD }}
            >
              <Calendar size={13} color={GOLD} />
              <span>Strict Date Window (Required)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  Start Date
                </label>
                <JiraInput
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  required
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: TEXT_LABEL }}>
                  End Date
                </label>
                <JiraInput
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  required
                  style={{ fontFamily: 'monospace', fontSize: 12, colorScheme: 'dark' }}
                />
              </div>
            </div>
          </div>

          {/* Assignees */}
          <div>
            <label style={{ ...fieldLabel, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={13} color={GOLD} />
              Assign Contributor(s)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
              {employees.map(emp => {
                const isSel = selectedAssigneeIds.includes(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => toggleAssignee(emp.id)}
                    className="flex items-center gap-2.5 p-2 rounded-lg cursor-pointer transition-all"
                    style={{
                      background: isSel ? 'rgba(56,221,159,0.10)' : DARK_CARD,
                      border: `1px solid ${isSel ? 'rgba(56,221,159,0.40)' : BORDER}`,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => {}}
                      className="cursor-pointer flex-shrink-0"
                      style={{ accentColor: '#38dd9f' }}
                    />
                    <img
                      src={emp.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emp.full_name}`}
                      alt={emp.full_name}
                      className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                      style={{ border: `1px solid ${BORDER}` }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" style={{ color: TEXT_PRIMARY }}>
                        {emp.full_name}
                      </div>
                      <div className="text-[10px] truncate" style={{ color: TEXT_MUTED }}>
                        {emp.role_title}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2.5 px-6 py-3.5 flex-shrink-0"
          style={{ borderTop: `1px solid ${BORDER}`, background: DARK_CARD }}
        >
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary text-xs">
            {submitting ? <RefreshCw size={13} className="animate-spin" /> : <CheckSquare size={13} />}
            <span>Schedule Deliverable</span>
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
}

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Layers,
  Search,
  Check,
  User,
  Tag,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  X,
} from 'lucide-react';
import { LIST_GROUP_FIELDS, getGroupFieldLabel } from '../utils/taskGrouping';

const RECENT_STORAGE_KEY = 'pmpulse_recent_group_fields';

const FIELD_ICONS = {
  assignee: User,
  type: Tag,
  status: CheckCircle2,
  priority: AlertTriangle,
  dueDate: Calendar,
};

function readRecentFields() {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentField(fieldId) {
  if (!fieldId) return [];
  try {
    const prev = readRecentFields().filter(f => f !== fieldId);
    const next = [fieldId, ...prev].slice(0, 2);
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [fieldId];
  }
}

export default function TaskGroupButton({
  value = null,
  onChange,
  fields = LIST_GROUP_FIELDS,
  align = 'auto',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [recentIds, setRecentIds] = useState(() => readRecentFields());
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const [menuAlignLeft, setMenuAlignLeft] = useState(align === 'left');

  useEffect(() => {
    if (!isOpen) return;
    if (align === 'left') {
      setMenuAlignLeft(true);
    } else if (align === 'right') {
      setMenuAlignLeft(false);
    } else if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setMenuAlignLeft(rect.left < window.innerWidth / 2);
    }

    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, align]);

  const filteredFields = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return fields;
    return fields.filter(f => f.label.toLowerCase().includes(q));
  }, [fields, search]);

  const recentFields = useMemo(() => {
    const availableMap = new Map(fields.map(f => [f.id, f]));
    const q = search.trim().toLowerCase();
    return recentIds
      .map(id => availableMap.get(id))
      .filter(f => f && (!q || f.label.toLowerCase().includes(q)));
  }, [fields, recentIds, search]);

  const handleSelectField = (fieldId) => {
    const nextValue = value === fieldId ? null : fieldId;
    if (nextValue) {
      setRecentIds(saveRecentField(nextValue));
    }
    onChange?.(nextValue);
    setIsOpen(false);
    setSearch('');
  };

  const handleClear = () => {
    onChange?.(null);
    setIsOpen(false);
    setSearch('');
  };

  const activeLabel = value ? getGroupFieldLabel(value) : '';

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`border rounded-md px-3.5 py-1.5 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer select-none ${
          isOpen || value
            ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 border-blue-500 dark:border-blue-500 shadow-sm'
            : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
        }`}
        title={value ? `Grouped by ${activeLabel}` : 'Group work items'}
      >
        <Layers className={`w-4 h-4 ${value ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'}`} />
        <span>{value ? `Group: ${activeLabel}` : 'Group'}</span>
      </button>

      {isOpen && (
        <div
          className={`absolute top-full mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden animate-fade-in ${
            menuAlignLeft ? 'left-0' : 'right-0'
          }`}
        >
          {/* Search grouping options */}
          <div className="p-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search grouping options"
                className="w-full text-xs pl-8 pr-7 py-1.5 rounded-lg border border-blue-500/70 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1.5">
            {recentFields.length > 0 && (
              <div className="mb-1 pb-1 border-b border-slate-100 dark:border-slate-800">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Recently used
                </div>
                {recentFields.map(field => {
                  const Icon = FIELD_ICONS[field.id] || Layers;
                  const isActive = value === field.id;
                  return (
                    <button
                      key={`recent-${field.id}`}
                      type="button"
                      onClick={() => handleSelectField(field.id)}
                      className={`w-full px-3 py-2 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 opacity-80" />
                        <span>{field.label}</span>
                      </span>
                      {isActive && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              All fields
            </div>
            {filteredFields.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-400 text-center">No matching fields</div>
            ) : (
              filteredFields.map(field => {
                const Icon = FIELD_ICONS[field.id] || Layers;
                const isActive = value === field.id;
                return (
                  <button
                    key={field.id}
                    type="button"
                    onClick={() => handleSelectField(field.id)}
                    className={`w-full px-3 py-2 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5 opacity-80" />
                      <span>{field.label}</span>
                    </span>
                    {isActive && <Check className="w-3.5 h-3.5" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
            <button
              type="button"
              disabled={!value}
              onClick={handleClear}
              className={`text-xs font-medium transition-colors ${
                value
                  ? 'text-blue-600 dark:text-blue-400 hover:underline cursor-pointer'
                  : 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
              }`}
            >
              Clear selection
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

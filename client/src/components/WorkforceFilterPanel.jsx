import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, SlidersHorizontal, AlertCircle } from 'lucide-react';

export const EMPTY_WORKFORCE_FILTERS = {
  designations: [],
  designationOtherEnabled: false,
  designationOther: '',
  hometownQuery: '',
  dob: { exact: '', from: '', to: '' },
  salary: { rangeType: 'all', min: '', max: '', exact: '' },
  onboarded: { exact: '', from: '', to: '' },
  gmailIds: [],
  gmailQuery: '',
};

export const getActiveWorkforceFilterKeys = (filters) => {
  const keys = [];
  if (
    filters.designations?.length > 0 ||
    (filters.designationOtherEnabled && Boolean(filters.designationOther?.trim()))
  ) {
    keys.push('Designation');
  }
  if (Boolean(filters.hometownQuery?.trim())) keys.push('HomeTown');
  if (filters.dob?.exact || filters.dob?.from || filters.dob?.to) keys.push('DOB');
  if (filters.salary?.rangeType && filters.salary.rangeType !== 'all') keys.push('Salary');
  if (filters.onboarded?.exact || filters.onboarded?.from || filters.onboarded?.to) keys.push('OnboardedOn');
  if (filters.gmailIds?.length > 0 || Boolean(filters.gmailQuery?.trim())) keys.push('gmailId');
  return keys;
};

const PREDEFINED_SALARY_RANGES = [
  { id: 'lt50k', label: '< 50,000.00', min: 0, max: 49999.99 },
  { id: '50k_100k', label: '50,000.00 – 100,000.00', min: 50000, max: 100000 },
  { id: 'gt100k', label: '> 100,000.00', min: 100000.01, max: 999999999 },
  { id: 'unset', label: 'Not set', min: null, max: null },
];

export default function WorkforceFilterPanel({
  isOpen,
  onClose,
  filters,
  onChange,
  members = [],
  buttonRef,
}) {
  const panelRef = useRef(null);
  const [selectedField, setSelectedField] = useState(null);
  const [limitWarning, setLimitWarning] = useState('');

  // Right-column search/input local states
  const [designationSearch, setDesignationSearch] = useState('');
  const [gmailSearch, setGmailSearch] = useState('');
  const [gmailBottomInput, setGmailBottomInput] = useState(filters.gmailQuery || '');

  // Custom & exact salary inputs
  const [customMinSalary, setCustomMinSalary] = useState(
    filters.salary?.rangeType === 'custom' && filters.salary.min !== '' ? filters.salary.min : ''
  );
  const [customMaxSalary, setCustomMaxSalary] = useState(
    filters.salary?.rangeType === 'custom' && filters.salary.max !== '' ? filters.salary.max : ''
  );
  const [exactSalaryInput, setExactSalaryInput] = useState(
    filters.salary?.rangeType === 'exact' && filters.salary.exact !== '' ? filters.salary.exact : ''
  );

  const [panelStyle, setPanelStyle] = useState({ left: '0px', right: 'auto' });

  // Viewport-aware alignment matching FilterPanel.jsx
  useEffect(() => {
    if (!isOpen) return;
    setLimitWarning('');

    const updatePosition = () => {
      if (!buttonRef?.current) return;
      const btnRect = buttonRef.current.getBoundingClientRect();
      const panelWidth = Math.min(490, window.innerWidth - 32);
      const minLeft = window.innerWidth > 640 ? 72 : 16;
      const maxRight = window.innerWidth - 16;

      const shouldAlignLeft = btnRect.left < window.innerWidth / 2 || btnRect.right - panelWidth < minLeft;

      if (shouldAlignLeft) {
        let targetLeft = btnRect.left;
        if (targetLeft < minLeft) targetLeft = minLeft;
        if (targetLeft + panelWidth > maxRight) targetLeft = Math.max(minLeft, maxRight - panelWidth);
        setPanelStyle({
          left: `${targetLeft - btnRect.left}px`,
          right: 'auto',
          maxWidth: 'min(490px, calc(100vw - 32px))',
        });
      } else {
        let targetRight = btnRect.right;
        if (targetRight > maxRight) targetRight = maxRight;
        if (targetRight - panelWidth < minLeft) targetRight = Math.min(maxRight, minLeft + panelWidth);
        setPanelStyle({
          right: `${btnRect.right - targetRight}px`,
          left: 'auto',
          maxWidth: 'min(490px, calc(100vw - 32px))',
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, buttonRef]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(event.target) &&
        (!buttonRef?.current || !buttonRef.current.contains(event.target))
      ) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, onClose, buttonRef]);

  const activeKeys = useMemo(() => getActiveWorkforceFilterKeys(filters), [filters]);

  const canActivateField = (fieldKey) => {
    if (activeKeys.includes(fieldKey)) return true;
    if (activeKeys.length >= 2) {
      setLimitWarning('Maximum 2 filters can be applied simultaneously. Clear one active filter or click "Clear all".');
      return false;
    }
    setLimitWarning('');
    return true;
  };

  // Distinct options derived from members list
  const distinctDesignations = useMemo(() => {
    const set = new Set();
    members.forEach(m => {
      const raw = (m.role_title || '').trim();
      set.add(!raw || raw.toUpperCase() === 'NULL' ? 'NULL' : raw);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [members]);

  const distinctGmailIds = useMemo(() => {
    const set = new Set();
    members.forEach(m => {
      const g = (m.gmail_id || m.email || '').trim();
      if (g) set.add(g);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [members]);

  const toggleDesignation = (val) => {
    const current = filters.designations || [];
    const exists = current.includes(val);
    if (!exists && !activeKeys.includes('Designation') && !canActivateField('Designation')) return;
    setLimitWarning('');
    const updated = exists ? current.filter(v => v !== val) : [...current, val];
    onChange({ ...filters, designations: updated });
  };

  const toggleDesignationOther = () => {
    const nextEnabled = !filters.designationOtherEnabled;
    if (!nextEnabled) {
      setLimitWarning('');
      onChange({ ...filters, designationOtherEnabled: false, designationOther: '' });
      return;
    }
    if (!activeKeys.includes('Designation') && activeKeys.length >= 2) {
      setLimitWarning('Maximum 2 filters can be applied simultaneously. Clear one active filter or click "Clear all".');
      return;
    }
    setLimitWarning('');
    onChange({ ...filters, designationOtherEnabled: true });
  };

  const handleDesignationOtherInput = (val) => {
    if (val.trim() && !canActivateField('Designation')) return;
    setLimitWarning('');
    onChange({ ...filters, designationOtherEnabled: true, designationOther: val });
  };

  const handleHomeTownInput = (val) => {
    if (val.trim() && !canActivateField('HomeTown')) return;
    setLimitWarning('');
    onChange({ ...filters, hometownQuery: val });
  };

  const handleDobChange = (key, value) => {
    if (value && !canActivateField('DOB')) return;
    setLimitWarning('');
    const nextDob = key === 'exact'
      ? { exact: value, from: '', to: '' }
      : { ...filters.dob, exact: '', [key]: value };
    onChange({ ...filters, dob: nextDob });
  };

  const handleOnboardedChange = (key, value) => {
    if (value && !canActivateField('OnboardedOn')) return;
    setLimitWarning('');
    const nextOnboarded = key === 'exact'
      ? { exact: value, from: '', to: '' }
      : { ...filters.onboarded, exact: '', [key]: value };
    onChange({ ...filters, onboarded: nextOnboarded });
  };

  const handleSelectSalaryPreset = (rangeId) => {
    if (filters.salary?.rangeType === rangeId) {
      setLimitWarning('');
      onChange({ ...filters, salary: { rangeType: 'all', min: '', max: '', exact: '' } });
      return;
    }
    if (!canActivateField('Salary')) return;
    setLimitWarning('');
    const match = PREDEFINED_SALARY_RANGES.find(r => r.id === rangeId);
    onChange({
      ...filters,
      salary: {
        rangeType: rangeId,
        min: match?.min ?? '',
        max: match?.max ?? '',
        exact: '',
      },
    });
  };

  const handleApplyCustomSalary = (e) => {
    e.preventDefault();
    if (customMinSalary === '' && customMaxSalary === '') {
      onChange({ ...filters, salary: { rangeType: 'all', min: '', max: '', exact: '' } });
      return;
    }
    if (!canActivateField('Salary')) return;
    setLimitWarning('');
    const minVal = customMinSalary === '' ? 0 : Number(customMinSalary);
    const maxVal = customMaxSalary === '' ? 999999999 : Number(customMaxSalary);
    onChange({
      ...filters,
      salary: {
        rangeType: 'custom',
        min: Number.isFinite(minVal) ? minVal : 0,
        max: Number.isFinite(maxVal) ? maxVal : 999999999,
        exact: '',
      },
    });
  };

  const handleApplyExactSalary = (e) => {
    e.preventDefault();
    if (exactSalaryInput === '') {
      onChange({ ...filters, salary: { rangeType: 'all', min: '', max: '', exact: '' } });
      return;
    }
    const parsed = Number(exactSalaryInput);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    if (!canActivateField('Salary')) return;
    setLimitWarning('');
    onChange({
      ...filters,
      salary: {
        rangeType: 'exact',
        min: '',
        max: '',
        exact: Math.round(parsed * 100) / 100,
      },
    });
  };

  const toggleGmailCheckbox = (gmailVal) => {
    const current = filters.gmailIds || [];
    const exists = current.includes(gmailVal);
    if (!exists && !activeKeys.includes('gmailId') && !canActivateField('gmailId')) return;
    setLimitWarning('');
    const updated = exists ? current.filter(g => g !== gmailVal) : [...current, gmailVal];
    onChange({ ...filters, gmailIds: updated });
  };

  const handleSearchGmailBottom = (e) => {
    e.preventDefault();
    const trimmed = gmailBottomInput.trim();
    if (!trimmed) {
      setLimitWarning('');
      onChange({ ...filters, gmailQuery: '' });
      return;
    }
    if (!canActivateField('gmailId')) return;
    setLimitWarning('');
    onChange({ ...filters, gmailQuery: trimmed });
  };

  const handleClearAll = () => {
    setLimitWarning('');
    setCustomMinSalary('');
    setCustomMaxSalary('');
    setExactSalaryInput('');
    setGmailBottomInput('');
    onChange(EMPTY_WORKFORCE_FILTERS);
  };

  const designationCount =
    (filters.designations?.length || 0) +
    (filters.designationOtherEnabled && filters.designationOther?.trim() ? 1 : 0);

  const gmailCount =
    (filters.gmailIds?.length || 0) +
    (filters.gmailQuery?.trim() ? 1 : 0);

  const FIELDS = [
    { id: 'Designation', label: 'Designation', count: designationCount },
    { id: 'HomeTown', label: 'HomeTown', count: filters.hometownQuery?.trim() ? 1 : 0 },
    { id: 'DOB', label: 'DOB', count: (filters.dob?.exact || filters.dob?.from || filters.dob?.to) ? 1 : 0 },
    { id: 'Salary', label: 'Salary', count: filters.salary?.rangeType && filters.salary.rangeType !== 'all' ? 1 : 0 },
    { id: 'OnboardedOn', label: 'Onboarded On', count: (filters.onboarded?.exact || filters.onboarded?.from || filters.onboarded?.to) ? 1 : 0 },
    { id: 'gmailId', label: 'gmailId', count: gmailCount },
  ];

  if (!isOpen) return null;

  return (
    <div
      ref={panelRef}
      style={panelStyle}
      className="absolute top-full mt-2 w-[92vw] sm:w-[490px] rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0f172a] text-slate-800 dark:text-slate-100 z-[90] overflow-hidden"
    >
      {/* Limit Warning / Status Strip */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-600 dark:text-slate-300">
          Workforce Filters ({activeKeys.length}/2 active)
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          Up to 2 filters at a time
        </span>
      </div>

      {limitWarning && (
        <div className="px-4 py-2 bg-amber-500/15 border-b border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-medium flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{limitWarning}</span>
        </div>
      )}

      {/* Split Two-Column Body */}
      <div className="grid grid-cols-12 min-h-[300px] max-h-[410px]">
        {/* Left Column: 6 Fields */}
        <div className="col-span-5 border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-2 flex flex-col justify-between">
          <div className="space-y-1 overflow-y-auto">
            {FIELDS.map(field => {
              const isSelected = selectedField === field.id;
              const isFieldActive = field.count > 0;
              const isLockedOut = !isFieldActive && activeKeys.length >= 2;

              return (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => {
                    setLimitWarning('');
                    setSelectedField(field.id);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : isLockedOut
                        ? 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/40'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="truncate">{field.label}</span>
                  {field.count > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white">
                      {field.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Clear All Footer */}
          <div className="pt-2 mt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleClearAll}
              disabled={activeKeys.length === 0}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeKeys.length > 0
                  ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer'
                  : 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
              }`}
            >
              Clear all
            </button>
          </div>
        </div>

        {/* Right Column: Field Controls */}
        <div className="col-span-7 p-3.5 overflow-y-auto flex flex-col">
          {!selectedField ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-500 dark:text-slate-400 px-4">
              <SlidersHorizontal className="w-6 h-6 mb-2 opacity-60" />
              <p className="text-xs font-medium">Select a field to start creating a filter.</p>
            </div>
          ) : selectedField === 'Designation' ? (
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={designationSearch}
                  onChange={(e) => setDesignationSearch(e.target.value)}
                  placeholder="Search designations..."
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md py-1.5 pr-3 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  style={{ paddingLeft: '2rem' }}
                />
              </div>
              <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
                {distinctDesignations
                  .filter(d => d.toLowerCase().includes(designationSearch.toLowerCase()))
                  .map(desig => (
                    <label
                      key={desig}
                      className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={filters.designations.includes(desig)}
                        onChange={() => toggleDesignation(desig)}
                        className="rounded border-slate-400 text-amber-500 focus:ring-amber-500"
                      />
                      <span className={`truncate ${desig === 'NULL' ? 'font-mono text-slate-400' : ''}`}>
                        {desig}
                      </span>
                    </label>
                  ))}

                {/* "Other" option always rendered at the very bottom */}
                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 mt-1">
                  <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(filters.designationOtherEnabled)}
                      onChange={toggleDesignationOther}
                      className="rounded border-slate-400 text-amber-500 focus:ring-amber-500"
                    />
                    <span>Other</span>
                  </label>
                  {filters.designationOtherEnabled && (
                    <div className="px-2 pt-1.5 pb-1">
                      <input
                        type="text"
                        value={filters.designationOther}
                        onChange={(e) => handleDesignationOtherInput(e.target.value)}
                        placeholder="Enter designation..."
                        className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-500"
                        autoFocus
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : selectedField === 'HomeTown' ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Filter by HomeTown
                </label>
                <input
                  type="text"
                  value={filters.hometownQuery}
                  onChange={(e) => handleHomeTownInput(e.target.value)}
                  placeholder="Enter HomeTown name..."
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  autoFocus
                />
              </div>
              {filters.hometownQuery && (
                <button
                  type="button"
                  onClick={() => onChange({ ...filters, hometownQuery: '' })}
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Clear HomeTown filter
                </button>
              )}
            </div>
          ) : selectedField === 'DOB' ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Exact Date of Birth
                </label>
                <input
                  type="date"
                  value={filters.dob.exact}
                  onChange={(e) => handleDobChange('exact', e.target.value)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <p className="font-semibold text-slate-500 dark:text-slate-400">Or DOB Date Range</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[10px] text-slate-400 mb-1">From</span>
                    <input
                      type="date"
                      value={filters.dob.from}
                      onChange={(e) => handleDobChange('from', e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 text-[11px]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400 mb-1">To</span>
                    <input
                      type="date"
                      value={filters.dob.to}
                      onChange={(e) => handleDobChange('to', e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 text-[11px]"
                    />
                  </div>
                </div>
              </div>
              {(filters.dob.exact || filters.dob.from || filters.dob.to) && (
                <button
                  type="button"
                  onClick={() => onChange({ ...filters, dob: { exact: '', from: '', to: '' } })}
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Reset DOB filter
                </button>
              )}
            </div>
          ) : selectedField === 'Salary' ? (
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                {PREDEFINED_SALARY_RANGES.map(range => (
                  <button
                    key={range.id}
                    type="button"
                    onClick={() => handleSelectSalaryPreset(range.id)}
                    className={`w-full text-left px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                      filters.salary?.rangeType === range.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {range.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleApplyCustomSalary} className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <p className="font-semibold text-slate-500 dark:text-slate-400">Custom Salary Range</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Min"
                    value={customMinSalary}
                    onChange={(e) => setCustomMinSalary(e.target.value)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Max"
                    value={customMaxSalary}
                    onChange={(e) => setCustomMaxSalary(e.target.value)}
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary w-full py-1.5 text-xs justify-center"
                >
                  Apply Salary Range
                </button>
              </form>

              {/* Exact Salary Value below Custom Salary Range */}
              <form onSubmit={handleApplyExactSalary} className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <label className="block font-semibold text-slate-500 dark:text-slate-400">
                  Exact Salary Value
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Enter exact salary value..."
                  value={exactSalaryInput}
                  onChange={(e) => setExactSalaryInput(e.target.value)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="btn-primary w-full py-1.5 text-xs justify-center"
                >
                  Apply
                </button>
              </form>
            </div>
          ) : selectedField === 'OnboardedOn' ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Exact Onboarding Date
                </label>
                <input
                  type="date"
                  value={filters.onboarded.exact}
                  onChange={(e) => handleOnboardedChange('exact', e.target.value)}
                  className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <p className="font-semibold text-slate-500 dark:text-slate-400">Or Onboarding Date Range</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[10px] text-slate-400 mb-1">From</span>
                    <input
                      type="date"
                      value={filters.onboarded.from}
                      onChange={(e) => handleOnboardedChange('from', e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 text-[11px]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400 mb-1">To</span>
                    <input
                      type="date"
                      value={filters.onboarded.to}
                      onChange={(e) => handleOnboardedChange('to', e.target.value)}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 text-[11px]"
                    />
                  </div>
                </div>
              </div>
              {(filters.onboarded.exact || filters.onboarded.from || filters.onboarded.to) && (
                <button
                  type="button"
                  onClick={() => onChange({ ...filters, onboarded: { exact: '', from: '', to: '' } })}
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Reset Onboarded filter
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col justify-between h-full gap-2.5">
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={gmailSearch}
                    onChange={(e) => setGmailSearch(e.target.value)}
                    placeholder="Filter list..."
                    className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md py-1.5 pr-3 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-500 font-mono"
                    style={{ paddingLeft: '2rem' }}
                  />
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                  {distinctGmailIds
                    .filter(g => g.toLowerCase().includes(gmailSearch.toLowerCase()))
                    .map(gmail => (
                      <label
                        key={gmail}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer text-xs font-mono"
                      >
                        <input
                          type="checkbox"
                          checked={filters.gmailIds.includes(gmail)}
                          onChange={() => toggleGmailCheckbox(gmail)}
                          className="rounded border-slate-400 text-amber-500 focus:ring-amber-500"
                        />
                        <span className="truncate">{gmail}</span>
                      </label>
                    ))}
                </div>
              </div>

              {/* Bottom gmailId input + inline Search button */}
              <form
                onSubmit={handleSearchGmailBottom}
                className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={gmailBottomInput}
                  onChange={(e) => setGmailBottomInput(e.target.value)}
                  placeholder="Enter gmailId..."
                  className="flex-1 min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-yellow-500"
                />
                <button
                  type="submit"
                  className="btn-primary py-1.5 px-3 text-xs shrink-0"
                >
                  Search
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

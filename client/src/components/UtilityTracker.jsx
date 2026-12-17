import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import {
  Activity,
  Building2,
  Briefcase,
  FolderKanban,
  Sparkles,
  RefreshCw,
  Search,
  Key,
  ShieldCheck,
  BarChart3,
  Calendar,
  Users,
  Lock,
} from 'lucide-react';

function formatCompactTokens(num) {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function getQuotaBarColor(pct) {
  if (pct >= 90) return 'bg-rose-500';
  if (pct >= 70) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export default function UtilityTracker() {
  const [organizations, setOrganizations] = useState([]);
  const [summary, setSummary] = useState({
    total_organizations: 0,
    total_pm_workspaces: 0,
    total_projects: 0,
    requests_today: 0,
    requests_total: 0,
    tokens_today: 0,
    tokens_total: 0,
    daily_quota_limit: 500,
    active_api_key_masked: 'Not Configured',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedOrg, setSelectedOrg] = useState(null);

  const loadUtilityData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.utility.getTracker();
      setOrganizations(data.organizations || []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      setError(err.message || 'Failed to load Utility Tracker telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUtilityData();
  }, [loadUtilityData]);

  const filteredOrgs = organizations.filter((org) => {
    if (!search.trim()) return true;
    return String(org.organization_name || '').toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header Banner */}
      <div
        className="jira-card p-5 flex flex-wrap items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-lg bg-[var(--accent-gold)] text-[#1a1814]">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
                Utility Tracker
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[rgba(238,178,13,0.14)] text-[var(--accent-gold)] border border-[rgba(238,178,13,0.3)] font-mono">
                <Key className="w-3 h-3" />
                {summary.active_api_key_masked}
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-3)' }}>
              Organization-wise AI API usage, daily request &amp; percentage telemetry, and anonymized PM workspace &amp; project counts
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter organization..."
              className="jira-input pr-4 py-2 text-sm w-full"
              style={{ paddingLeft: '2.5rem' }}
            />
          </div>

          <button
            type="button"
            onClick={loadUtilityData}
            disabled={loading}
            className="btn-secondary py-2 px-3.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="jira-card p-4 border border-red-500/30 bg-red-500/10 text-red-400 text-xs">
          {error}
        </div>
      )}

      {/* Privacy Notice Pill */}
      <div
        className="jira-card px-4 py-2.5 flex items-center gap-2 text-xs border-l-4 border-l-[var(--accent-gold)]"
        style={{ background: 'var(--color-surface-solid)', color: 'var(--color-text-2)' }}
      >
        <Lock className="w-3.5 h-3.5 text-[var(--accent-gold)] flex-shrink-0" />
        <span>
          <strong>Privacy Guard Active:</strong> PM names, personal details, and project titles are anonymized across organizations — only numeric workspace &amp; project counts and AI usage telemetry are displayed.
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Organizations Tracked
            </p>
            <p className="text-2xl font-black mt-1 text-[var(--accent-gold)]">{summary.total_organizations}</p>
          </div>
          <div className="p-2.5 rounded-lg bg-[rgba(238,178,13,0.12)] text-[var(--accent-gold)]">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              PM Workspaces Created
            </p>
            <p className="text-2xl font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.total_pm_workspaces}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-400">
            <Briefcase className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Total Projects Across PMs
            </p>
            <p className="text-2xl font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.total_projects}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400">
            <FolderKanban className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              AI Usage (Today / Total)
            </p>
            <p className="text-lg font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.requests_today}{' '}
              <span className="text-xs font-semibold" style={{ color: 'var(--color-text-3)' }}>
                req · {formatCompactTokens(summary.tokens_today)} tok
              </span>
            </p>
            <p className="text-[10px] mt-0.5" style={{ color: 'var(--color-text-3)' }}>
              All-time: {summary.requests_total} req · {formatCompactTokens(summary.tokens_total)} tok
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-purple-500/10 text-purple-400">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Organization-Wise Tabular Ledger */}
      {loading ? (
        <div className="py-20 text-center jira-card" style={{ background: 'var(--color-surface-solid)' }}>
          <RefreshCw className="w-8 h-8 animate-spin text-[var(--accent-gold)] mx-auto mb-2" />
          <p className="text-sm" style={{ color: 'var(--color-text-3)' }}>
            Loading organization-wise utility metrics...
          </p>
        </div>
      ) : filteredOrgs.length === 0 ? (
        <div
          className="jira-card p-12 text-center rounded-xl space-y-2"
          style={{ background: 'var(--color-surface-solid)', color: 'var(--color-text-3)' }}
        >
          <BarChart3 className="w-8 h-8 mx-auto opacity-40" />
          <p className="text-sm font-semibold">No matching organizations found.</p>
        </div>
      ) : (
        <div className="jira-card overflow-hidden" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold" style={{ color: 'var(--color-text-1)' }}>
              Organization-Wise Utility &amp; AI Metering Ledger ({filteredOrgs.length})
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--color-text-3)' }}>
              Click any row for feature, role, 7-day daily &amp; anonymized PM workspace breakdown
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr
                  className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                  style={{ background: 'var(--table-th-bg)' }}
                >
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">PM Workspaces</th>
                  <th className="px-4 py-3">Projects per PM Workspace</th>
                  <th className="px-4 py-3">AI Usage Today</th>
                  <th className="px-4 py-3 min-w-[175px]">Daily Quota %</th>
                  <th className="px-4 py-3 min-w-[165px]">API Key Share %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {filteredOrgs.map((org) => {
                  const isInactive = String(org.status || 'active').toLowerCase() === 'inactive';
                  return (
                    <tr
                      key={org.organization_id}
                      onClick={() => setSelectedOrg(org)}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="font-bold text-sm group-hover:text-[var(--accent-gold)] transition-colors"
                            style={{ color: 'var(--color-text-1)' }}
                          >
                            {org.organization_name}
                          </span>
                          {org.is_current_org && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(238,178,13,0.16)] text-[var(--accent-gold)] border border-[rgba(238,178,13,0.35)]">
                              Your Org
                            </span>
                          )}
                          <span
                            className={`lozenge text-[10px] capitalize ${
                              isInactive
                                ? 'bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
                                : 'lozenge-success'
                            }`}
                          >
                            {isInactive ? 'Inactive' : 'Active'}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                          <Briefcase className="w-3.5 h-3.5" />
                          {org.pm_workspace_count} {org.pm_workspace_count === 1 ? 'Workspace' : 'Workspaces'}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        {org.pm_workspaces.length === 0 ? (
                          <span style={{ color: 'var(--color-text-3)' }}>0 projects (no PM workspaces)</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex flex-wrap gap-1.5">
                              {org.pm_workspaces.slice(0, 4).map((slot) => (
                                <span
                                  key={slot.slot_number}
                                  className="px-2 py-0.5 rounded text-[11px] font-semibold border border-slate-200 dark:border-slate-700"
                                  style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-2)' }}
                                >
                                  PM #{slot.slot_number}: <strong style={{ color: 'var(--color-text-1)' }}>{slot.project_count}</strong>
                                </span>
                              ))}
                              {org.pm_workspaces.length > 4 && (
                                <span className="text-[11px] font-semibold text-[var(--accent-gold)] self-center">
                                  +{org.pm_workspaces.length - 4} more
                                </span>
                              )}
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--color-text-3)' }}>
                              Total Projects: <strong style={{ color: 'var(--color-text-1)' }}>{org.total_projects}</strong>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        <div className="font-bold" style={{ color: 'var(--color-text-1)' }}>
                          {org.requests_today} / {org.daily_quota_limit} req today
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-3)' }}>
                          {formatCompactTokens(org.tokens_today)} tok today · All-time: {org.requests_total} req ({formatCompactTokens(org.tokens_total)})
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span style={{ color: 'var(--color-text-1)' }}>{org.daily_quota_pct}%</span>
                            <span className="text-[10px] font-normal" style={{ color: 'var(--color-text-3)' }}>
                              Daily Cap
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${getQuotaBarColor(org.daily_quota_pct)}`}
                              style={{ width: `${Math.min(100, org.daily_quota_pct)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-[var(--accent-gold)]">{org.api_key_share_pct}%</span>
                            <span className="text-[10px] font-normal" style={{ color: 'var(--color-text-3)' }}>
                              Total Share
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent-gold)] transition-all"
                              style={{ width: `${Math.min(100, org.api_key_share_pct)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Drill-Down Modal (Strictly Centered via Portal, Zero Sensitive Names) */}
      {selectedOrg && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && setSelectedOrg(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto jira-card p-6 border shadow-2xl space-y-5 animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            {/* Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-700/60 gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-[var(--accent-gold)] text-[#1a1814]">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-base" style={{ color: 'var(--color-text-1)' }}>
                      {selectedOrg.organization_name} — Utility Telemetry
                    </h3>
                    {selectedOrg.is_current_org && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[rgba(238,178,13,0.16)] text-[var(--accent-gold)]">
                        Your Org
                      </span>
                    )}
                  </div>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-3)' }}>
                    {selectedOrg.pm_workspace_count} PM Workspaces · {selectedOrg.total_projects} Projects ·{' '}
                    {selectedOrg.requests_today} / {selectedOrg.daily_quota_limit} Daily Req ({selectedOrg.daily_quota_pct}%) ·{' '}
                    API Key Share: {selectedOrg.api_key_share_pct}%
                  </p>
                </div>
              </div>
            </div>

            {/* Section 1: Anonymized PM Workspaces & Project Counts */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--color-text-2)' }}>
                <Briefcase className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                PM Workspaces &amp; Project Counts (Anonymized)
              </h4>
              {selectedOrg.pm_workspaces.length === 0 ? (
                <div className="p-4 text-xs rounded-lg border border-slate-200 dark:border-slate-700/60 text-center" style={{ color: 'var(--color-text-3)' }}>
                  No PM workspaces created for this organization yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-3)' }} className="uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-700">
                        <th className="px-3.5 py-2.5">Workspace Identifier</th>
                        <th className="px-3.5 py-2.5">Number of Projects</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {selectedOrg.pm_workspaces.map((ws) => (
                        <tr key={ws.slot_number}>
                          <td className="px-3.5 py-2.5 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                            {ws.slot_label}
                          </td>
                          <td className="px-3.5 py-2.5 font-bold text-[var(--accent-gold)]">
                            {ws.project_count} {ws.project_count === 1 ? 'Project' : 'Projects'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Section 2: AI Usage By Feature */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--color-text-2)' }}>
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                AI Usage Breakdown by Feature
              </h4>
              {selectedOrg.feature_breakdown.length === 0 ? (
                <div className="p-4 text-xs rounded-lg border border-slate-200 dark:border-slate-700/60 text-center" style={{ color: 'var(--color-text-3)' }}>
                  No AI requests recorded for this organization yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700/60">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-3)' }} className="uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-700">
                        <th className="px-3.5 py-2.5">Feature</th>
                        <th className="px-3.5 py-2.5">Requests Today</th>
                        <th className="px-3.5 py-2.5">Total Requests</th>
                        <th className="px-3.5 py-2.5">Total Tokens</th>
                        <th className="px-3.5 py-2.5 min-w-[140px]">Org Share %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {selectedOrg.feature_breakdown.map((f) => (
                        <tr key={f.feature}>
                          <td className="px-3.5 py-2.5 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                            {f.label}
                          </td>
                          <td className="px-3.5 py-2.5" style={{ color: 'var(--color-text-2)' }}>
                            {f.requests_today}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                            {f.requests_total}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono" style={{ color: 'var(--color-text-2)' }}>
                            {formatCompactTokens(f.tokens_total)}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--accent-gold)]"
                                  style={{ width: `${Math.min(100, f.share_pct)}%` }}
                                />
                              </div>
                              <span className="font-bold text-[11px] w-10 text-right text-[var(--accent-gold)]">
                                {f.share_pct}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Section 3: Role + Masked API Key + 7-Day Trend */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--color-text-2)' }}>
                  <Users className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  Usage by Dashboard Role &amp; API Key
                </h4>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden">
                  {selectedOrg.role_breakdown.length === 0 ? (
                    <div className="p-4 text-xs text-center" style={{ color: 'var(--color-text-3)' }}>
                      No role usage recorded yet.
                    </div>
                  ) : (
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-3)' }} className="uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-700">
                          <th className="px-3 py-2">Role</th>
                          <th className="px-3 py-2">Requests</th>
                          <th className="px-3 py-2">Tokens</th>
                          <th className="px-3 py-2">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {selectedOrg.role_breakdown.map((r) => (
                          <tr key={r.role_key}>
                            <td className="px-3 py-2 font-semibold" style={{ color: 'var(--color-text-1)' }}>
                              {r.role_label}
                            </td>
                            <td className="px-3 py-2" style={{ color: 'var(--color-text-2)' }}>
                              {r.requests_total}
                            </td>
                            <td className="px-3 py-2 font-mono" style={{ color: 'var(--color-text-2)' }}>
                              {formatCompactTokens(r.tokens_total)}
                            </td>
                            <td className="px-3 py-2 font-bold text-[var(--accent-gold)]">
                              {r.share_pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {selectedOrg.api_key_breakdown.length > 0 && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-3)' }} className="uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-700">
                          <th className="px-3 py-2">API Key (Masked)</th>
                          <th className="px-3 py-2">Today</th>
                          <th className="px-3 py-2">Total</th>
                          <th className="px-3 py-2">Tokens</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {selectedOrg.api_key_breakdown.map((k) => (
                          <tr key={`${k.api_key_fingerprint}-${k.api_key_masked}`}>
                            <td className="px-3 py-2 font-mono font-bold text-[var(--accent-gold)]">
                              {k.api_key_masked}
                            </td>
                            <td className="px-3 py-2" style={{ color: 'var(--color-text-2)' }}>{k.requests_today}</td>
                            <td className="px-3 py-2" style={{ color: 'var(--color-text-1)' }}>{k.requests_total}</td>
                            <td className="px-3 py-2 font-mono" style={{ color: 'var(--color-text-2)' }}>
                              {formatCompactTokens(k.tokens_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--color-text-2)' }}>
                  <Calendar className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  Last 7 Days Daily AI Usage
                </h4>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden">
                  {selectedOrg.daily_trend.length === 0 ? (
                    <div className="p-4 text-xs text-center" style={{ color: 'var(--color-text-3)' }}>
                      No requests recorded in the past 7 days.
                    </div>
                  ) : (
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr style={{ background: 'var(--table-th-bg)', color: 'var(--color-text-3)' }} className="uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-700">
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Req</th>
                          <th className="px-3 py-2">Input</th>
                          <th className="px-3 py-2">Output</th>
                          <th className="px-3 py-2">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {selectedOrg.daily_trend.map((d) => (
                          <tr key={d.usage_date}>
                            <td className="px-3 py-2 font-mono" style={{ color: 'var(--color-text-1)' }}>{d.usage_date}</td>
                            <td className="px-3 py-2 font-semibold" style={{ color: 'var(--color-text-1)' }}>{d.requests}</td>
                            <td className="px-3 py-2 font-mono" style={{ color: 'var(--color-text-3)' }}>{formatCompactTokens(d.prompt_tokens)}</td>
                            <td className="px-3 py-2 font-mono" style={{ color: 'var(--color-text-3)' }}>{formatCompactTokens(d.output_tokens)}</td>
                            <td className="px-3 py-2 font-mono font-bold text-[var(--accent-gold)]">{formatCompactTokens(d.total_tokens)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end border-t border-slate-200 dark:border-slate-700/60">
              <button
                type="button"
                onClick={() => setSelectedOrg(null)}
                className="btn-secondary cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

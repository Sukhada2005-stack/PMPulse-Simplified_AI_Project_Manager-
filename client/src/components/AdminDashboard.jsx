import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import {
  Building2,
  Plus,
  Search,
  Globe,
  MapPin,
  Users,
  ShieldCheck,
  Briefcase,
  FolderKanban,
  Mail,
  Phone,
  Key,
  UserPlus,
  Trash2,
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Lock,
  Edit2,
  Save,
} from 'lucide-react';

const RESIDENCY_OPTIONS = [
  'India / Mumbai (ap-south-1)',
  'US / Virginia (us-east-1)',
  'US / Oregon (us-west-2)',
  'EU / Frankfurt (eu-central-1)',
  'EU / Ireland (eu-west-1)',
  'Asia Pacific / Singapore (ap-southeast-1)',
];

const COMPANY_SIZE_OPTIONS = [
  '1-10 employees',
  '11-50 employees',
  '51-200 employees',
  '201-500 employees',
  '501-1000 employees',
  '1000+ employees',
];

function createEmptySuperuserRow() {
  return {
    full_name: '',
    gmail_id: '',
    contact: '',
    designation: 'Chief Technology Officer',
    workspace_email: '',
    temporary_password: '',
  };
}

function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = 'Pulse@';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export default function AdminDashboard() {
  const [organizations, setOrganizations] = useState([]);
  const [summary, setSummary] = useState({
    total_organizations: 0,
    total_superusers: 0,
    total_pms: 0,
    total_contributors: 0,
    total_projects: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [statusBanner, setStatusBanner] = useState(null);

  // Add Organization Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [primaryDomains, setPrimaryDomains] = useState('');
  const [dataResidency, setDataResidency] = useState(RESIDENCY_OPTIONS[0]);
  const [companySize, setCompanySize] = useState(COMPANY_SIZE_OPTIONS[2]);
  const [superuserEntries, setSuperuserEntries] = useState([createEmptySuperuserRow()]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Organization Details & Edit Modal State
  const [selectedOrgDetails, setSelectedOrgDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [isEditingOrg, setIsEditingOrg] = useState(false);
  const [editOrgForm, setEditOrgForm] = useState({
    name: '',
    primary_domains: '',
    data_residency: RESIDENCY_OPTIONS[0],
    company_size: COMPANY_SIZE_OPTIONS[2],
    status: 'active',
  });
  const [editOrgError, setEditOrgError] = useState('');
  const [savingOrgEdit, setSavingOrgEdit] = useState(false);

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    setErrorBanner('');
    try {
      const data = await api.admin.getOrganizations();
      setOrganizations(data.organizations || []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      setErrorBanner(err.message || 'Failed to load organizations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  const handleOpenAddModal = () => {
    setOrgName('');
    setPrimaryDomains('');
    setDataResidency(RESIDENCY_OPTIONS[0]);
    setCompanySize(COMPANY_SIZE_OPTIONS[2]);
    setSuperuserEntries([createEmptySuperuserRow()]);
    setFormError('');
    setShowAddModal(true);
  };

  const handleAddMoreSuperuser = () => {
    setSuperuserEntries(prev => [...prev, createEmptySuperuserRow()]);
  };

  const handleRemoveSuperuserRow = (index) => {
    if (superuserEntries.length <= 1) return;
    setSuperuserEntries(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleSuperuserFieldChange = (index, field, value) => {
    setSuperuserEntries(prev =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const handleCreateOrganization = async (e) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      const payload = {
        name: orgName.trim(),
        primary_domains: primaryDomains.trim(),
        data_residency: dataResidency,
        company_size: companySize,
        superusers: superuserEntries.map(row => ({
          full_name: row.full_name.trim(),
          gmail_id: row.gmail_id.trim(),
          contact: row.contact.trim(),
          designation: row.designation.trim(),
          workspace_email: row.workspace_email.trim(),
          temporary_password: row.temporary_password.trim(),
        })),
        login_url: window.location.origin,
      };

      const res = await api.admin.createOrganization(payload);
      setShowAddModal(false);
      setStatusBanner({
        message: res.message,
        mailResults: res.mail_results || [],
      });
      await loadOrganizations();
    } catch (err) {
      setFormError(err.message || 'Failed to create organization workspace');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenOrgDetails = async (orgId) => {
    setLoadingDetails(true);
    setIsEditingOrg(false);
    setEditOrgError('');
    setSelectedOrgDetails({ loading: true });
    try {
      const data = await api.admin.getOrganizationDetails(orgId);
      setSelectedOrgDetails({
        loading: false,
        organization: data.organization,
        superusers: data.superusers || [],
      });
    } catch (err) {
      setSelectedOrgDetails(null);
      setErrorBanner(err.message || 'Failed to load organization details');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleCloseOrgModal = () => {
    if (savingOrgEdit) return;
    setIsEditingOrg(false);
    setEditOrgError('');
    setSelectedOrgDetails(null);
  };

  const handleStartEditOrg = () => {
    const org = selectedOrgDetails?.organization;
    if (!org) return;
    setEditOrgForm({
      name: org.name || '',
      primary_domains: org.primary_domains || '',
      data_residency: org.data_residency || RESIDENCY_OPTIONS[0],
      company_size: org.company_size || COMPANY_SIZE_OPTIONS[2],
      status: String(org.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active',
    });
    setEditOrgError('');
    setIsEditingOrg(true);
  };

  const handleSaveOrgEdit = async (e) => {
    e.preventDefault();
    const orgId = selectedOrgDetails?.organization?.id;
    if (!orgId) return;

    setEditOrgError('');
    setSavingOrgEdit(true);
    try {
      const payload = {
        name: editOrgForm.name.trim(),
        primary_domains: editOrgForm.primary_domains.trim(),
        data_residency: editOrgForm.data_residency,
        company_size: editOrgForm.company_size,
        status: editOrgForm.status === 'inactive' ? 'inactive' : 'active',
      };
      const res = await api.admin.updateOrganization(orgId, payload);
      setSelectedOrgDetails((prev) => ({
        loading: false,
        organization: res.organization,
        superusers: res.superusers || prev?.superusers || [],
      }));
      setIsEditingOrg(false);
      setStatusBanner({
        message: res.message || `Organization "${res.organization?.name}" updated.`,
        mailResults: [],
      });
      await loadOrganizations();
    } catch (err) {
      setEditOrgError(err.message || 'Failed to update organization details');
    } finally {
      setSavingOrgEdit(false);
    }
  };

  const filteredOrgs = organizations.filter((org) => {
    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    return (
      String(org.name || '').toLowerCase().includes(term) ||
      String(org.primary_domains || '').toLowerCase().includes(term) ||
      String(org.data_residency || '').toLowerCase().includes(term) ||
      String(org.superuser_names || '').toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header Banner — Add Organization button strictly placed top-right opposite page heading */}
      <div
        className="jira-card p-5 flex flex-wrap items-center justify-between gap-4"
        style={{ background: 'var(--color-surface-solid)' }}
      >
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-lg bg-[var(--accent-gold)] text-[#1a1814]">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--color-text-1)' }}>
              Platform Organizations Hub
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-3)' }}>
              Provision multi-tenant Organization Workspaces and grouped Superuser Administrators
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search organizations or domains..."
              className="jira-input pr-4 py-2 text-sm w-full"
              style={{ paddingLeft: '2.5rem' }}
            />
          </div>

          <button
            type="button"
            onClick={handleOpenAddModal}
            className="btn-primary py-2 px-4 text-sm w-full sm:w-auto whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Organization</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusBanner && (
        <div
          className="jira-card p-4 border-l-4 border-l-emerald-500 flex items-start justify-between gap-4"
          style={{ background: 'var(--color-surface-solid)' }}
        >
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-500 text-sm">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{statusBanner.message}</span>
            </div>
            {Array.isArray(statusBanner.mailResults) && statusBanner.mailResults.length > 0 && (
              <div className="space-y-1 pl-6" style={{ color: 'var(--color-text-2)' }}>
                {statusBanner.mailResults.map((mr, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-[var(--accent-gold)] flex-shrink-0" />
                    <span>
                      <strong>{mr.full_name}</strong> ({mr.gmail_id}):{' '}
                      {mr.sent ? (
                        <span className="text-emerald-500 font-semibold">Credentials emailed successfully</span>
                      ) : (
                        <span className="text-amber-500 font-medium">
                          Created in DB; email delivery notice: {mr.reason || 'SMTP not configured'}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-gray-400 hover:text-gray-600 p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="jira-card p-4 border border-red-500/30 bg-red-500/10 text-red-400 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button type="button" onClick={() => setErrorBanner('')} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Platform KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Active Organizations
            </p>
            <p className="text-2xl font-black mt-1 text-[var(--accent-gold)]">
              {summary.active_organizations ?? summary.total_organizations}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-[rgba(238,178,13,0.12)] text-[var(--accent-gold)]">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Organization Superusers
            </p>
            <p className="text-2xl font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.total_superusers}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Project Managers
            </p>
            <p className="text-2xl font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.total_pms}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400">
            <Briefcase className="w-5 h-5" />
          </div>
        </div>

        <div className="jira-card p-4 flex items-center justify-between" style={{ background: 'var(--color-surface-solid)' }}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
              Contributors & Projects
            </p>
            <p className="text-2xl font-black mt-1" style={{ color: 'var(--color-text-1)' }}>
              {summary.total_contributors}{' '}
              <span className="text-xs font-semibold" style={{ color: 'var(--color-text-3)' }}>
                / {summary.total_projects} proj
              </span>
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-purple-500/10 text-purple-400">
            <FolderKanban className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Clickable Organizations List Table */}
      {loading ? (
        <div className="py-20 text-center jira-card" style={{ background: 'var(--color-surface-solid)' }}>
          <RefreshCw className="w-8 h-8 animate-spin text-[var(--accent-gold)] mx-auto mb-2" />
          <p className="text-sm" style={{ color: 'var(--color-text-3)' }}>
            Loading subscribed organizations...
          </p>
        </div>
      ) : filteredOrgs.length === 0 ? (
        <div
          className="jira-card p-12 text-center rounded-xl space-y-2"
          style={{ background: 'var(--color-surface-solid)', color: 'var(--color-text-3)' }}
        >
          <Building2 className="w-8 h-8 mx-auto opacity-40" />
          <p className="text-sm font-semibold">No organizations found.</p>
          <p className="text-xs">Click &quot;Add Organization&quot; above to onboard a new tenant workspace.</p>
        </div>
      ) : (
        <div className="jira-card overflow-hidden" style={{ background: 'var(--color-surface-solid)' }}>
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between">
            <h2 className="text-sm font-bold" style={{ color: 'var(--color-text-1)' }}>
              Organizations Subscribed to PMPulse ({filteredOrgs.length})
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--color-text-3)' }}>
              Click any organization record to inspect details &amp; linked superusers
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr
                  className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700"
                  style={{ background: 'var(--table-th-bg)' }}
                >
                  <th className="px-4 py-3">Organization Name</th>
                  <th className="px-4 py-3">Primary Domain(s)</th>
                  <th className="px-4 py-3">Data Residency</th>
                  <th className="px-4 py-3">Company Size</th>
                  <th className="px-4 py-3">Superusers</th>
                  <th className="px-4 py-3">Tenant Metrics</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {filteredOrgs.map((org) => {
                  const isInactive = String(org.status || 'active').toLowerCase() === 'inactive';
                  return (
                  <tr
                    key={org.id}
                    onClick={() => handleOpenOrgDetails(org.id)}
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition-colors cursor-pointer group"
                  >
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-sm group-hover:text-[var(--accent-gold)] transition-colors" style={{ color: 'var(--color-text-1)' }}>
                        {org.name}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[var(--accent-gold)] font-semibold">
                      {org.primary_domains}
                    </td>
                    <td className="px-4 py-3.5 text-xs" style={{ color: 'var(--color-text-2)' }}>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                        {org.data_residency}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs" style={{ color: 'var(--color-text-2)' }}>
                      {org.company_size}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-[rgba(238,178,13,0.14)] text-[var(--accent-gold)]">
                        <ShieldCheck className="w-3 h-3" />
                        {org.superuser_count}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs" style={{ color: 'var(--color-text-2)' }}>
                      <span className="font-semibold">{org.pm_count}</span> PMs ·{' '}
                      <span className="font-semibold">{org.contributor_count}</span> Contributors ·{' '}
                      <span className="font-semibold">{org.project_count}</span> Projects
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`lozenge capitalize ${
                          isInactive
                            ? 'bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
                            : 'lozenge-success'
                        }`}
                      >
                        {isInactive ? 'Inactive' : 'Active'}
                      </span>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── MODAL 1: Create Organization Workspace (Portal guarantees true viewport center) ── */}
      {showAddModal && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && !submitting && setShowAddModal(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto jira-card p-6 border shadow-2xl space-y-5 animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded bg-[var(--accent-gold)] text-[#1a1814]">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                    Create Organization Workspace
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--color-text-3)' }}>
                    Configure tenant profile and provision one or more grouped Superuser accounts
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowAddModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateOrganization} className="space-y-5 text-xs">
              {/* Organization Metadata Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                    Name of the Organization *
                  </label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g. Acme Robotics Pvt Ltd"
                    className="jira-input"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                    Primary Domain(s) *
                  </label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={primaryDomains}
                      onChange={(e) => setPrimaryDomains(e.target.value)}
                      placeholder="e.g. @company.com, @subsidiary.com"
                      className="jira-input"
                      style={{ paddingLeft: '2.25rem' }}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                    Data Residency / Region Preference *
                  </label>
                  <select
                    value={dataResidency}
                    onChange={(e) => setDataResidency(e.target.value)}
                    className="jira-input"
                    required
                  >
                    {RESIDENCY_OPTIONS.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                    Company Size *
                  </label>
                  <select
                    value={companySize}
                    onChange={(e) => setCompanySize(e.target.value)}
                    className="jira-input"
                    required
                  >
                    {COMPANY_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Superusers Section (Dedicated Div container + Add More button right after) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5" style={{ color: 'var(--color-text-1)' }}>
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    Superuser Credentials &amp; Provisioning ({superuserEntries.length})
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--color-text-3)' }}>
                    All listed Superusers share this Organization&apos;s Superuser Dashboard
                  </span>
                </div>

                {/* Repeating Superuser <div> */}
                <div className="space-y-3">
                  {superuserEntries.map((su, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3"
                      style={{ background: 'var(--table-th-bg)' }}
                    >
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700/60">
                        <span className="text-xs font-bold text-[var(--accent-gold)]">
                          Superuser #{idx + 1}
                        </span>
                        {superuserEntries.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSuperuserRow(idx)}
                            className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            Name of the Superuser *
                          </label>
                          <input
                            type="text"
                            required
                            value={su.full_name}
                            onChange={(e) => handleSuperuserFieldChange(idx, 'full_name', e.target.value)}
                            placeholder="e.g. Priya Deshmukh"
                            className="jira-input"
                          />
                        </div>

                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            GmailId of the Superuser (Personal Mail for Credentials) *
                          </label>
                          <div className="relative">
                            <Mail className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              required
                              value={su.gmail_id}
                              onChange={(e) => handleSuperuserFieldChange(idx, 'gmail_id', e.target.value)}
                              placeholder="e.g. priya.deshmukh@gmail.com"
                              className="jira-input"
                              style={{ paddingLeft: '2.25rem' }}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            Contact of the Superuser *
                          </label>
                          <div className="relative">
                            <Phone className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              required
                              value={su.contact}
                              onChange={(e) => handleSuperuserFieldChange(idx, 'contact', e.target.value)}
                              placeholder="e.g. +91-9876543210"
                              className="jira-input"
                              style={{ paddingLeft: '2.25rem' }}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            Designation of Superuser *
                          </label>
                          <input
                            type="text"
                            required
                            value={su.designation}
                            onChange={(e) => handleSuperuserFieldChange(idx, 'designation', e.target.value)}
                            placeholder="e.g. VP Engineering / Director"
                            className="jira-input"
                          />
                        </div>

                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            Workspace GmailID / Email ID (Login ID) *
                          </label>
                          <div className="relative">
                            <Mail className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="email"
                              required
                              value={su.workspace_email}
                              onChange={(e) => handleSuperuserFieldChange(idx, 'workspace_email', e.target.value)}
                              placeholder="e.g. priya.deshmukh@acme.pulsepm.internal"
                              className="jira-input"
                              style={{ paddingLeft: '2.25rem' }}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block font-bold mb-1 uppercase tracking-wider text-[10px]" style={{ color: 'var(--color-text-2)' }}>
                            Temporary Password *
                          </label>
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <Key className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                required
                                value={su.temporary_password}
                                onChange={(e) => handleSuperuserFieldChange(idx, 'temporary_password', e.target.value)}
                                placeholder="Min 6 characters"
                                className="jira-input font-mono"
                                style={{ paddingLeft: '2.25rem' }}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSuperuserFieldChange(idx, 'temporary_password', generateTempPassword())}
                              className="btn-secondary py-2 px-2.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              Auto
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add More Button strictly positioned after the Superuser div */}
                <button
                  type="button"
                  onClick={handleAddMoreSuperuser}
                  className="btn-secondary py-2 px-3.5 text-xs font-bold inline-flex items-center gap-1.5 border-dashed hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add More</span>
                </button>
              </div>

              <div className="p-3 rounded-lg border border-amber-500/25 bg-amber-500/5 text-[11px] flex items-center gap-2" style={{ color: 'var(--color-text-2)' }}>
                <Lock className="w-4 h-4 text-[var(--accent-gold)] flex-shrink-0" />
                <span>
                  Each Superuser&apos;s Workspace Email ID and Temporary Password will be emailed to their Personal GmailId and will enforce a mandatory password reset on first login.
                </span>
              </div>

              {/* Footer Actions */}
              <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-200 dark:border-slate-700/60">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowAddModal(false)}
                  className="btn-secondary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary cursor-pointer"
                >
                  {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Building2 className="w-3.5 h-3.5" />}
                  <span>Create Organization Workspace</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── MODAL 2: Tenant Organization Details & Edit Modal (Portal centers inside visible viewport) ── */}
      {selectedOrgDetails && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={(e) => e.target === e.currentTarget && handleCloseOrgModal()}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto jira-card p-6 border shadow-2xl space-y-5 animate-fade-up"
            style={{ background: 'var(--color-surface-solid)' }}
          >
            {selectedOrgDetails.loading || loadingDetails ? (
              <div className="py-12 text-center">
                <RefreshCw className="w-7 h-7 animate-spin text-[var(--accent-gold)] mx-auto mb-2" />
                <p className="text-xs" style={{ color: 'var(--color-text-3)' }}>
                  Loading organization details...
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-700/60 gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-[var(--accent-gold)] text-[#1a1814]">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-base" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.name}
                        </h3>
                        {String(selectedOrgDetails.organization?.status || 'active').toLowerCase() === 'inactive' ? (
                          <span className="lozenge bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600 capitalize">
                            Inactive
                          </span>
                        ) : (
                          <span className="lozenge lozenge-success capitalize">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-3)' }}>
                        Tenant Workspace ID #{selectedOrgDetails.organization?.id} · Created{' '}
                        {selectedOrgDetails.organization?.created_at
                          ? new Date(selectedOrgDetails.organization.created_at).toLocaleDateString()
                          : '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isEditingOrg && (
                      <button
                        type="button"
                        onClick={handleStartEditOrg}
                        className="btn-secondary py-1.5 px-3 text-xs font-semibold flex items-center gap-1.5 hover:border-[var(--accent-gold)] hover:text-[var(--accent-gold)] transition-all cursor-pointer"
                        title="Edit Organization Details"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>

                {isEditingOrg ? (
                  <form onSubmit={handleSaveOrgEdit} className="space-y-4 text-xs">
                    {editOrgError && (
                      <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        <span>{editOrgError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                          Name of the Organization *
                        </label>
                        <input
                          type="text"
                          required
                          value={editOrgForm.name}
                          onChange={(e) => setEditOrgForm((prev) => ({ ...prev, name: e.target.value }))}
                          className="jira-input"
                        />
                      </div>

                      <div>
                        <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                          Primary Domain(s) *
                        </label>
                        <div className="relative">
                          <Globe className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            value={editOrgForm.primary_domains}
                            onChange={(e) => setEditOrgForm((prev) => ({ ...prev, primary_domains: e.target.value }))}
                            className="jira-input"
                            style={{ paddingLeft: '2.25rem' }}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                          Data Residency / Region Preference *
                        </label>
                        <select
                          value={editOrgForm.data_residency}
                          onChange={(e) => setEditOrgForm((prev) => ({ ...prev, data_residency: e.target.value }))}
                          className="jira-input"
                          required
                        >
                          {!RESIDENCY_OPTIONS.includes(editOrgForm.data_residency) && editOrgForm.data_residency && (
                            <option value={editOrgForm.data_residency}>{editOrgForm.data_residency}</option>
                          )}
                          {RESIDENCY_OPTIONS.map((region) => (
                            <option key={region} value={region}>
                              {region}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold mb-1 uppercase tracking-wider text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                          Company Size *
                        </label>
                        <select
                          value={editOrgForm.company_size}
                          onChange={(e) => setEditOrgForm((prev) => ({ ...prev, company_size: e.target.value }))}
                          className="jira-input"
                          required
                        >
                          {!COMPANY_SIZE_OPTIONS.includes(editOrgForm.company_size) && editOrgForm.company_size && (
                            <option value={editOrgForm.company_size}>{editOrgForm.company_size}</option>
                          )}
                          {COMPANY_SIZE_OPTIONS.map((size) => (
                            <option key={size} value={size}>
                              {size}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Organization Active / Inactive Toggle Switch */}
                    <div
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/70 flex items-center justify-between gap-4"
                      style={{ background: 'var(--table-th-bg)' }}
                    >
                      <div>
                        <div className="font-bold text-xs uppercase tracking-wider" style={{ color: 'var(--color-text-1)' }}>
                          Organization Status
                        </div>
                        <p className="text-[11px] mt-0.5" style={{ color: 'var(--color-text-3)' }}>
                          Inactive restricts Sprint History &amp; Executive Deck analytics while keeping Active Sprints operational
                        </p>
                      </div>

                      <div className="flex items-center gap-3 flex-shrink-0">
                        <span
                          className={`text-xs font-bold uppercase tracking-wider ${
                            editOrgForm.status === 'active'
                              ? 'text-emerald-500'
                              : 'text-slate-400'
                          }`}
                        >
                          {editOrgForm.status === 'active' ? 'Active' : 'Inactive'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={editOrgForm.status === 'active'}
                          aria-label="Toggle organization active status"
                          onClick={() =>
                            setEditOrgForm((prev) => ({
                              ...prev,
                              status: prev.status === 'active' ? 'inactive' : 'active',
                            }))
                          }
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent-gold)] focus:ring-offset-1 ${
                            editOrgForm.status === 'active'
                              ? 'bg-emerald-500'
                              : 'bg-slate-400 dark:bg-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                              editOrgForm.status === 'active' ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end gap-2.5 border-t border-slate-200 dark:border-slate-700/60">
                      <button
                        type="button"
                        disabled={savingOrgEdit}
                        onClick={() => {
                          setIsEditingOrg(false);
                          setEditOrgError('');
                        }}
                        className="btn-secondary cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingOrgEdit}
                        className="btn-primary cursor-pointer"
                      >
                        {savingOrgEdit ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>Save Changes</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {/* Organization Specifications */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
                          Primary Domain(s)
                        </div>
                        <div className="font-mono font-bold text-[var(--accent-gold)] mt-1">
                          {selectedOrgDetails.organization?.primary_domains}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
                          Data Residency / Region
                        </div>
                        <div className="font-semibold mt-1" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.data_residency}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-text-3)' }}>
                          Company Size
                        </div>
                        <div className="font-semibold mt-1" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.company_size}
                        </div>
                      </div>
                    </div>

                    {/* Live Tenant Telemetry */}
                    <div className="grid grid-cols-4 gap-3 text-center text-xs">
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-lg font-black text-[var(--accent-gold)]">
                          {selectedOrgDetails.organization?.superuser_count ?? 0}
                        </div>
                        <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--color-text-3)' }}>
                          Superusers
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-lg font-black" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.pm_count ?? 0}
                        </div>
                        <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--color-text-3)' }}>
                          PMs
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-lg font-black" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.contributor_count ?? 0}
                        </div>
                        <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--color-text-3)' }}>
                          Contributors
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ background: 'var(--table-th-bg)' }}>
                        <div className="text-lg font-black" style={{ color: 'var(--color-text-1)' }}>
                          {selectedOrgDetails.organization?.project_count ?? 0}
                        </div>
                        <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--color-text-3)' }}>
                          Projects
                        </div>
                      </div>
                    </div>

                    {/* Linked Superusers Directory (Displayed strictly inside the Tenant Modal) */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--color-text-2)' }}>
                        <Users className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                        Connected Organization Superusers ({selectedOrgDetails.superusers?.length || 0})
                      </h4>

                      {selectedOrgDetails.superusers?.length === 0 ? (
                        <div className="p-4 text-center text-xs rounded-lg border border-slate-200 dark:border-slate-700/60" style={{ color: 'var(--color-text-3)' }}>
                          No superusers linked yet.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {selectedOrgDetails.superusers.map((su) => (
                            <div
                              key={su.id}
                              className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-3 text-xs"
                              style={{ background: 'var(--table-th-bg)' }}
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm" style={{ color: 'var(--color-text-1)' }}>
                                    {su.full_name}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[var(--accent-gold)]">
                                    · {su.designation}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--color-text-2)' }}>
                                  <span className="inline-flex items-center gap-1 font-mono">
                                    <Key className="w-3 h-3 text-[var(--accent-gold)]" />
                                    Login: {su.workspace_email}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="w-3 h-3 text-gray-400" />
                                    Personal: {su.gmail_id}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="w-3 h-3 text-gray-400" />
                                    {su.contact}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                {su.is_first_login === 1 ? (
                                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                    Password Reset Pending
                                  </span>
                                ) : (
                                  <span className="lozenge lozenge-success">Verified Active</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 flex justify-end border-t border-slate-200 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={handleCloseOrgModal}
                        className="btn-secondary cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

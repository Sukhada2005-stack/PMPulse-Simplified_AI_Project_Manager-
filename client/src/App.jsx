import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import Sidebar from './components/Sidebar';
import LandingPage from './components/LandingPage';
import SetPassword from './components/SetPassword';
import SessionReauthModal from './components/SessionReauthModal';
import { Loader2, Sun, Moon, LogOut, Search } from 'lucide-react';
import { api } from './services/api';
import { getTabItem, setTabItem, removeTabItem, getStoredUser } from './utils/tabSession';

// Lazy-loaded dashboard components for fast initial load and code splitting
const PMDashboard = lazy(() => import('./components/PMDashboard'));
const CalendarMatrix = lazy(() => import('./components/CalendarMatrix'));
const WorkforceDirectory = lazy(() => import('./components/WorkforceDirectory'));
const Employee360View = lazy(() => import('./components/Employee360View'));
const AISummaryHub = lazy(() => import('./components/AISummaryHub'));
const EmployeeDashboard = lazy(() => import('./components/EmployeeDashboard'));
const EmployeeDailyLogs = lazy(() => import('./components/EmployeeDailyLogs'));
const SuperuserDashboard = lazy(() => import('./components/SuperuserDashboard'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const OrganizationWorkforce = lazy(() => import('./components/OrganizationWorkforce'));
const UtilityTracker = lazy(() => import('./components/UtilityTracker'));
const AuditLog = lazy(() => import('./components/AuditLog'));
const OtherWorkspaces = lazy(() => import('./components/OtherWorkspaces'));
const PersonalProfile = lazy(() => import('./components/PersonalProfile'));

const VALID_ADMIN_TABS = new Set([
  'admin_hub',
  'utility_tracker',
  'personal_profile',
]);

const VALID_SUPERUSER_TABS = new Set([
  'superuser_hub',
  'organization_workforce',
  'audit_log',
  'personal_profile',
]);

const VALID_PM_TABS = new Set([
  'dashboard',
  'other_workspaces',
  'calendar_matrix',
  'pm_daily_logs',
  'workforce',
  'employee_360',
  'ai_summary',
  'audit_log',
  'personal_profile',
]);

const VALID_EMPLOYEE_TABS = new Set([
  'employee_overview',
  'employee_dash',
  'employee_daily_logs',
  'audit_log',
  'personal_profile',
]);

const PROJECT_SCOPED_TABS = new Set([
  'dashboard',
  'calendar_matrix',
  'pm_daily_logs',
  'ai_summary',
  'employee_dash',
  'employee_daily_logs',
]);

function readUrlNavParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      tab: params.get('tab') || null,
      employeeId: params.get('employeeId') || null,
      projectId: params.get('projectId') || null,
    };
  } catch {
    return { tab: null, employeeId: null, projectId: null };
  }
}

function MainApp() {
  const { user, isPM, loading, logout, sessionExpired } = useAuth();
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const urlNav = readUrlNavParams();
      if (urlNav.tab) return urlNav.tab;
      const storedTab = getTabItem('pmpulse_active_tab');
      if (storedTab) return storedTab;
      const u = getStoredUser();
      if (u) {
        if (u?.user_type === 'pm') return 'other_workspaces';
        if (u?.user_type === 'superuser') return 'superuser_hub';
        return 'employee_overview';
      }
      return 'other_workspaces';
    } catch {
      return 'other_workspaces';
    }
  });

  const [previousTab, setPreviousTab] = useState(null);
  const [workforceViewState, setWorkforceViewState] = useState({
    search: '',
    activeKpiFilter: 'all',
    tablePage: 1,
  });

  useEffect(() => {
    if (activeTab) {
      setTabItem('pmpulse_active_tab', activeTab);
    }
  }, [activeTab]);

  const [selectedProjectId, setSelectedProjectId] = useState(() => {
    try {
      return readUrlNavParams().projectId || getTabItem('pmpulse_selected_project_id') || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (selectedProjectId) {
      setTabItem('pmpulse_selected_project_id', String(selectedProjectId));
    } else {
      removeTabItem('pmpulse_selected_project_id');
    }
  }, [selectedProjectId]);

  const [selected360EmployeeId, setSelected360EmployeeId] = useState(() => {
    try {
      return readUrlNavParams().employeeId || getTabItem('pmpulse_selected_360_employee_id') || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (selected360EmployeeId) {
      setTabItem('pmpulse_selected_360_employee_id', String(selected360EmployeeId));
    } else {
      removeTabItem('pmpulse_selected_360_employee_id');
    }
  }, [selected360EmployeeId]);

  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef(null);
  
  const [workspaces, setWorkspaces] = useState([]);
  const [selectedWorkspace, setSelectedWorkspace] = useState(() => {
    try { return JSON.parse(getTabItem('pmpulse_active_workspace')) || null; }
    catch { return null; }
  });

  useEffect(() => {
    if (selectedWorkspace) setTabItem('pmpulse_active_workspace', JSON.stringify(selectedWorkspace));
    else removeTabItem('pmpulse_active_workspace');
  }, [selectedWorkspace]);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedAiDimension, setSelectedAiDimension] = useState('project_based');
  const [sidebarExpanded, setSidebarExpanded] = useState(false);

  useEffect(() => {
    const fetchWorkspaces = async () => {
      try {
        const res = await api.projects.getAll();
        const projectList = res.projects || [];
        setWorkspaces(projectList);
        const urlProjectId = readUrlNavParams().projectId || selectedProjectId;
        setSelectedWorkspace(prev => {
          if (urlProjectId) {
            const urlMatch = projectList.find(p => String(p.id) === String(urlProjectId));
            if (urlMatch) return urlMatch;
          }
          if (!prev) return projectList[0] || null;
          const match = projectList.find(p => String(p.id) === String(prev.id));
          return match || projectList[0] || prev;
        });
      } catch (err) {
        console.error('Failed to load workspaces:', err);
      }
    };
    if (user && !sessionExpired) {
      fetchWorkspaces();
    }
  }, [user?.id, sessionExpired]);

  useEffect(() => {
    if (activeTab !== 'employee_daily_logs' && activeTab !== 'pm_daily_logs') return;
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  const prevUserRef = useRef(user?.id);
  const prevLoadingRef = useRef(loading);
  const isPopStateRef = useRef(false);
  const historyInitializedRef = useRef(false);

  useEffect(() => {
    const justFinishedInitialLoad = prevLoadingRef.current && !loading;
    prevLoadingRef.current = loading;

    if (!loading && user) {
      const userChanged = prevUserRef.current && prevUserRef.current !== user.id;
      const isFreshLogin = !prevUserRef.current && !justFinishedInitialLoad;

      if (userChanged || isFreshLogin) {
        setSelected360EmployeeId(null);
        setSelectedProjectId(null);
        setPreviousTab(null);
        setWorkforceViewState({ search: '', activeKpiFilter: 'all', tablePage: 1 });
        if (isPM) {
          setActiveTab('other_workspaces');
        } else if (user.user_type === 'admin') {
          setActiveTab('admin_hub');
        } else if (user.user_type !== 'superuser') {
          setActiveTab('employee_overview');
        }
      }
      prevUserRef.current = user.id;

      if (isPM && (!VALID_PM_TABS.has(activeTab) || activeTab === 'employee_dash' || activeTab === 'employee_overview')) {
        setActiveTab('other_workspaces');
      }
      if (!isPM && user.user_type !== 'superuser' && user.user_type !== 'admin' && !VALID_EMPLOYEE_TABS.has(activeTab)) {
        setActiveTab('employee_overview');
      }
      if (user.user_type === 'superuser' && !VALID_SUPERUSER_TABS.has(activeTab)) {
        setActiveTab('superuser_hub');
      }
      if (user.user_type === 'admin' && !VALID_ADMIN_TABS.has(activeTab)) {
        setActiveTab('admin_hub');
      }
    } else if (!loading && !user) {
      prevUserRef.current = null;
      historyInitializedRef.current = false;
      setSelected360EmployeeId(null);
      setSelectedProjectId(null);
      setPreviousTab(null);
      setWorkforceViewState({ search: '', activeKpiFilter: 'all', tablePage: 1 });
      if (window.location.search) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    }
  }, [user?.id, user?.user_type, loading, isPM, activeTab]);

  // Browser Back/Forward history synchronization
  useEffect(() => {
    const handlePopState = (event) => {
      if (!user) return;
      const state = event.state && event.state.tab ? event.state : readUrlNavParams();
      if (!state?.tab) return;
      isPopStateRef.current = true;
      setActiveTab(state.tab);
      setSelected360EmployeeId(state.employeeId || null);
      if (state.projectId !== undefined) {
        setSelectedProjectId(state.projectId || null);
        if (state.projectId && workspaces.length > 0) {
          const match = workspaces.find(w => String(w.id) === String(state.projectId));
          if (match) setSelectedWorkspace(match);
        }
      }
      setTimeout(() => {
        isPopStateRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user, workspaces]);

  useEffect(() => {
    if (loading || !user || user.is_first_login === 1) return;

    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }

    const params = new URLSearchParams();
    if (activeTab) params.set('tab', activeTab);
    if (activeTab === 'employee_360' && selected360EmployeeId) {
      params.set('employeeId', String(selected360EmployeeId));
    }
    const effectiveProjectId = selectedProjectId || selectedWorkspace?.id;
    if (PROJECT_SCOPED_TABS.has(activeTab) && effectiveProjectId) {
      params.set('projectId', String(effectiveProjectId));
    }

    const nextSearch = params.toString() ? `?${params.toString()}` : '';
    const nextUrl = `${window.location.pathname}${nextSearch}`;
    const historyState = {
      tab: activeTab,
      employeeId: activeTab === 'employee_360' ? (selected360EmployeeId ? String(selected360EmployeeId) : null) : null,
      projectId: PROJECT_SCOPED_TABS.has(activeTab) ? (effectiveProjectId ? String(effectiveProjectId) : null) : null,
    };

    if (!historyInitializedRef.current) {
      window.history.replaceState(historyState, '', nextUrl);
      historyInitializedRef.current = true;
    } else if (window.location.search !== nextSearch) {
      window.history.pushState(historyState, '', nextUrl);
    }
  }, [activeTab, selected360EmployeeId, selectedProjectId, selectedWorkspace?.id, user?.id, user?.is_first_login, loading]);

  const [initialDashboardView, setInitialDashboardView] = useState('workspace');

  const handleNavigateTab = (tabId, projectId = null, view = null) => {
    if (projectId) {
      setSelectedProjectId(projectId);
      const ws = workspaces.find(w => String(w.id) === String(projectId));
      if (ws) {
        setSelectedWorkspace(ws);
      } else {
        api.projects.getById(projectId)
          .then(res => {
            if (res.project) setSelectedWorkspace(res.project);
          })
          .catch(err => console.error("Failed to load navigated workspace:", err));
      }
    }
    if (view) {
      setInitialDashboardView(view);
    } else if (tabId === 'dashboard') {
      setInitialDashboardView('workspace');
    }
    if (tabId !== activeTab) {
      setPreviousTab(activeTab);
    }
    setActiveTab(tabId);
  };

  const handleSelectEmployee360 = (employeeId) => {
    if (activeTab !== 'employee_360') {
      setPreviousTab(activeTab);
    }
    setSelected360EmployeeId(employeeId ? String(employeeId) : null);
    setActiveTab('employee_360');
  };

  /* ── Loading Splash ──────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center" style={{ background: 'var(--color-bg)' }}>
        <div
          className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5 shadow-lg"
          style={{ background: 'linear-gradient(135deg, #eeb20d, #f2b50d)' }}
        >
          <span className="text-white font-black text-2xl" style={{ color: '#161410' }}>P</span>
        </div>
        <Loader2 className="w-6 h-6 animate-spin mb-3" style={{ color: '#eeb20d' }} />
        <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-1)' }}>Initializing PulsePM…</h2>
        <p className="text-sm mt-1" style={{ color: 'var(--color-text-3)' }}>Connecting to relational data core and AI engine</p>
      </div>
    );
  }

  if (!user) {
    return <LandingPage />;
  }

  if (user.is_first_login === 1) {
    return <SetPassword />;
  }


  /* ── Page Title lookup ───────────────────────────────────────── */
  const pageTitles = {
    dashboard:       'Project Dashboard',
    other_workspaces:'Dashboard',
    calendar_matrix: 'Calendar Matrix Tracker',
    pm_daily_logs:   'Daily Logs',
    workforce:       'Workforce Directory',
    employee_360:    'Employee 360° Analytics',
    ai_summary:      'AI Executive Summary Hub',
    employee_overview: 'Dashboard',
    employee_dash:   'My Tasks & Daily Log',
    employee_daily_logs: 'Daily Logs',
    personal_profile: 'Personal Profile',
    organization_workforce: 'Organization Workforce',
    utility_tracker: 'Utility Tracker',
    admin_hub: 'Platform Organizations Hub',
    audit_log: 'Audit Log',
  };
  const pageTitle = user.user_type === 'admin'
    ? (activeTab === 'utility_tracker' ? 'Utility Tracker' : 'Platform Organizations Hub')
    : user.user_type === 'superuser'
      ? (user.organization_name ? `${user.organization_name} — Superuser Hub` : 'Superuser Hub')
      : (pageTitles[activeTab] || 'PulsePM');

  const { isDark, toggleTheme } = useTheme();

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--color-bg)', overflow: 'hidden' }}>

      {/* Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        activeAiDimension={selectedAiDimension}
        onExpandChange={setSidebarExpanded}
        onSelectTab={(tab, dimension) => {
          if (tab === 'dashboard') {
            setInitialDashboardView('workspace');
          }
          if ((tab === 'personal_profile' || tab === 'employee_360') && activeTab !== tab) {
            setPreviousTab(activeTab);
          }
          setActiveTab(tab);
          if (dimension) {
            setSelectedAiDimension(dimension);
          }
        }}
      />

      {/* Main Content Area */}
      <div
        className="page-shell flex flex-col"
        style={{ flex: 1, minWidth: 0, paddingTop: '72px' }}
      >
        {/* Top Bar */}
        <header
          className="jira-topbar no-print flex items-center justify-between"
          style={{
            height: '72px',
            padding: '0 24px',
            left: sidebarExpanded ? '220px' : '56px',
            transition: 'left 0.22s cubic-bezier(0.4,0,0.2,1), background 0.3s ease',
          }}
        >
          
          {/* Left: Logo */}
          <div className="flex flex-col justify-center h-full pt-1 z-10 select-none">
            <h1
              className="text-3xl font-black tracking-tight"
              style={{ color: 'var(--color-text-1)', lineHeight: '1' }}
            >
              PMPulse
            </h1>
            <div
              className="flex items-center gap-1.5 mt-1"
              style={{ color: 'var(--color-text-1)', fontSize: '11px', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.08em' }}
            >
              <span>BY</span>
              <img
                src="/acube-cube.png"
                onError={(e) => { e.currentTarget.src = "https://www.acubeai.com/favicon-32x32.png"; }}
                alt="Acube AI Logo"
                className="w-4 h-4 object-contain"
              />
              <span className="font-bold tracking-widest text-[12px]">ACUBE AI</span>
            </div>
          </div>

          {/* Center: Search Bar (Only shown on Daily Logs; hidden in contributor workspace navbar) */}
          {activeTab === 'employee_daily_logs' ? (
            <div className="flex items-center gap-2 flex-1 max-w-2xl mx-4 min-w-0 hidden md:flex relative">
              <div className="relative w-full min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search projects or workspaces..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => setIsDropdownOpen(true)}
                  onBlur={() => setTimeout(() => setIsDropdownOpen(false), 200)}
                  className="bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-yellow-500 dark:focus:border-yellow-500 rounded-md py-1.5 pl-10 pr-12 text-sm w-full min-w-0 transition-all text-slate-900 dark:text-slate-100 placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  <kbd className="hidden sm:inline-block border border-slate-300 dark:border-slate-600 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900 shadow-sm leading-none">
                    Ctrl K
                  </kbd>
                </div>
              </div>
              <button 
                onClick={() => {
                  setIsDropdownOpen(prev => !prev);
                  searchInputRef.current?.focus();
                }}
                className="px-4 py-1.5 text-sm font-medium rounded-md bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap flex-shrink-0"
              >
                Search Workspace
              </button>

              {isDropdownOpen && workspaces.length > 0 && (
                <ul className="absolute top-full mt-2 w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl z-50 overflow-hidden left-0">
                  {workspaces
                    .filter(workspace => !searchQuery || (workspace.name || workspace.title || '').toLowerCase().includes(searchQuery.toLowerCase()))
                    .map(workspace => (
                    <li
                      key={workspace.id}
                      onMouseDown={(e) => {
                        e.preventDefault(); // Prevent input blur
                        setSelectedWorkspace(workspace);
                        setSelectedProjectId(workspace.id);
                        setSearchQuery(workspace.name || workspace.title);
                        setIsDropdownOpen(false);
                      }}
                      className="p-3 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-sm text-slate-700 dark:text-slate-300"
                    >
                      {workspace.name || workspace.title}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="flex-1 min-w-0 max-w-2xl mx-4"></div>
          )}

          {/* Right: Actions */}
          <div className="flex items-center gap-4 flex-shrink-0 z-10">
            {/* Superuser / Platform Admin Profile Trigger */}
            {(user.user_type === 'superuser' || user.user_type === 'admin') && (
              <button
                type="button"
                onClick={() => {
                  if (activeTab !== 'personal_profile') {
                    setPreviousTab(activeTab);
                  }
                  setActiveTab('personal_profile');
                }}
                title={`${user?.full_name || 'Superuser'} - View Personal Profile`}
                aria-label="View Personal Profile"
                className="flex items-center gap-2 px-2 py-1 rounded-lg transition-all cursor-pointer border"
                style={{
                  background: activeTab === 'personal_profile' ? 'rgba(238,178,13,0.18)' : 'var(--page-title-bg)',
                  borderColor: activeTab === 'personal_profile' ? 'rgba(238,178,13,0.55)' : 'var(--page-title-border)',
                  color: 'var(--color-text-1)',
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    background: activeTab === 'personal_profile' ? '#eeb20d' : 'rgba(238,178,13,0.18)',
                    color: activeTab === 'personal_profile' ? '#081122' : 'var(--accent-gold)',
                    fontSize: 11,
                    fontWeight: 800,
                    overflow: 'hidden',
                    border: activeTab === 'personal_profile' ? '1.5px solid #eeb20d' : '1px solid rgba(238,178,13,0.45)',
                    flexShrink: 0,
                  }}
                >
                  {user?.avatar_url ? (
                    <img
                      src={user.avatar_url}
                      alt={user?.full_name || 'Superuser'}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    user?.full_name ? user.full_name.charAt(0).toUpperCase() : 'S'
                  )}
                </span>
                <span className="hidden md:inline text-xs font-semibold truncate max-w-[120px]">
                  {user?.full_name || 'Profile'}
                </span>
              </button>
            )}

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="theme-toggle-btn"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle theme"
            >
              {isDark
                ? <Sun size={16} style={{ color: 'var(--accent-gold)' }} />
                : <Moon size={16} style={{ color: 'var(--color-text-2)' }} />
              }
            </button>
            {user.user_type !== 'superuser' && (
              <div
                className="text-[12px] font-bold hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg"
                style={{ background: 'var(--page-title-bg)', color: 'var(--color-text-2)', border: '1px solid var(--page-title-border)' }}
              >
                {pageTitle}
              </div>
            )}

            {/* Sign Out Button */}
            <button
              onClick={logout}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors border border-transparent hover:border-gray-200 dark:hover:border-white/10"
              style={{ color: 'var(--color-text-2)' }}
              title="Sign Out"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main
          className="flex-1 p-6"
          style={{ minWidth: 0 }}
        >
          <Suspense fallback={
            <div className="flex flex-col items-center justify-center min-h-[360px] w-full py-20">
              <Loader2 className="w-8 h-8 animate-spin mb-3" style={{ color: 'var(--accent-gold, #eeb20d)' }} />
              <span className="text-sm font-semibold" style={{ color: 'var(--color-text-3)' }}>Loading module…</span>
            </div>
          }>
            {/* Personal Profile View (accessible to PM, Superuser, and Contributor) */}
            {activeTab === 'personal_profile' && (
              <PersonalProfile
                user={user}
                onBack={() => {
                  if (previousTab && previousTab !== 'personal_profile') {
                    setActiveTab(previousTab);
                  } else if (user?.user_type === 'superuser') {
                    setActiveTab('superuser_hub');
                  } else if (isPM) {
                    setActiveTab('other_workspaces');
                  } else {
                    setActiveTab('employee_dash');
                  }
                }}
              />
            )}

            {/* PM Views */}
            {isPM && activeTab !== 'personal_profile' && (
              <>
                {activeTab === 'dashboard' && (
                  <PMDashboard
                    onNavigateTab={handleNavigateTab}
                    onSelectEmployee360={handleSelectEmployee360}
                    selectedWorkspace={selectedWorkspace}
                    initialSidebarView={initialDashboardView}
                  />
                )}

                {activeTab === 'other_workspaces' && (
                  <OtherWorkspaces
                    onNavigateTab={handleNavigateTab}
                  />
                )}

                {activeTab === 'pm_daily_logs' && (
                  <EmployeeDailyLogs selectedWorkspace={selectedWorkspace} />
                )}

                {activeTab === 'calendar_matrix' && (
                  <CalendarMatrix
                    selectedProjectId={selectedProjectId || selectedWorkspace?.id}
                    onSelectProject={(id) => {
                      setSelectedProjectId(id);
                      if (id && id !== 'fleet') {
                        const ws = workspaces.find(w => String(w.id) === String(id));
                        if (ws) setSelectedWorkspace(ws);
                      }
                    }}
                    onNavigateTab={handleNavigateTab}
                    onOpenAISummary={() => setActiveTab('ai_summary')}
                  />
                )}

                {activeTab === 'workforce' && (
                  <WorkforceDirectory
                    onSelectEmployee360={handleSelectEmployee360}
                    persistedState={workforceViewState}
                    onPersistState={setWorkforceViewState}
                  />
                )}

                {activeTab === 'employee_360' && (
                  <Employee360View
                    employeeId={selected360EmployeeId}
                    onSelectEmployee={(empId) => setSelected360EmployeeId(empId ? String(empId) : null)}
                    onBack={() => {
                      if (previousTab && previousTab !== 'employee_360' && previousTab !== 'personal_profile') {
                        setActiveTab(previousTab);
                      } else {
                        setActiveTab('workforce');
                      }
                    }}
                  />
                )}

                {activeTab === 'ai_summary' && (
                  <div className="space-y-4 animate-fade-up">
                    <div>
                      <h1 className="text-2xl font-bold" style={{ color: 'var(--color-text-1)' }}>
                        AI Executive Summary Hub
                      </h1>
                    </div>
                    <AISummaryHub
                      selectedWorkspace={selectedWorkspace}
                      activeDimension={selectedAiDimension}
                      onDimensionChange={setSelectedAiDimension}
                    />
                  </div>
                )}

                {activeTab === 'audit_log' && (
                  <AuditLog />
                )}
              </>
            )}

            {/* Platform Admin View */}
            {user?.user_type === 'admin' && activeTab !== 'personal_profile' && (
              activeTab === 'utility_tracker' ? <UtilityTracker /> : <AdminDashboard />
            )}

            {/* Superuser View */}
            {user?.user_type === 'superuser' && activeTab !== 'personal_profile' && (
              activeTab === 'organization_workforce' ? (
                <OrganizationWorkforce />
              ) : activeTab === 'audit_log' ? (
                <AuditLog />
              ) : (
                <SuperuserDashboard />
              )
            )}

            {/* Employee View */}
            {!isPM && user?.user_type !== 'superuser' && user?.user_type !== 'admin' && activeTab !== 'personal_profile' && (
              <>
                {activeTab === 'employee_overview' && (
                  <OtherWorkspaces onNavigateTab={handleNavigateTab} />
                )}
                {activeTab === 'employee_dash' && (
                  <EmployeeDashboard
                    selectedWorkspace={selectedWorkspace}
                    onNavigateTab={handleNavigateTab}
                  />
                )}
                {activeTab === 'employee_daily_logs' && <EmployeeDailyLogs selectedWorkspace={selectedWorkspace} />}
                {activeTab === 'audit_log' && <AuditLog />}
              </>
            )}
          </Suspense>
        </main>

        {/* Footer */}
        <footer
          className="no-print"
          style={{
            padding: '12px 24px',
            borderTop: '1px solid var(--footer-border)',
            background: 'var(--footer-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span className="text-xs font-bold" style={{ color: 'var(--color-text-2)' }}>
            PulsePM — Lightweight AI Project Management
          </span>
        </footer>
      </div>
      
      {/* Global Session Re-auth Modal - only for established sessions */}
      {user && <SessionReauthModal />}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ThemeProvider>
  );
}

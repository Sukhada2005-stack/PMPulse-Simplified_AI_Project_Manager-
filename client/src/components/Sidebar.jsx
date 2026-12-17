import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Users,
  BarChart3,
  Sparkles,
  ShieldCheck,
  Building2,
  User,
  LogOut,
  Zap,
  FolderKanban,
  ScrollText,
  Activity,
} from 'lucide-react';

export default function Sidebar({ activeTab, onSelectTab, activeAiDimension, onExpandChange }) {
  const { user, isPM } = useAuth();
  const [expanded, setExpanded] = useState(false);

  const isAdmin = user?.user_type === 'admin';
  const isSuperuser = user?.user_type === 'superuser';

  const adminNavItems = [
    { id: 'admin_hub', label: 'Organizations Hub', icon: Building2, highlight: true },
    { id: 'utility_tracker', label: 'Utility Tracker', icon: Activity },
  ];

  const superuserNavItems = [
    { id: 'superuser_hub', label: 'Superuser Hub', icon: ShieldCheck, highlight: true },
    { id: 'organization_workforce', label: 'Organization Workforce', icon: Users },
    { id: 'audit_log', label: 'Audit Log', icon: ScrollText },
  ];

  const pmNavItems = [
    { id: 'other_workspaces', label: 'Dashboard',               icon: FolderKanban },
    { id: 'workforce',        label: 'Workforce Directory',     icon: Users },
    { id: 'employee_360',     label: 'Employee 360° Analytics', icon: BarChart3 },
    { id: 'ai_summary',       label: 'AI Summary Hub',          icon: Sparkles, highlight: true },
    { id: 'audit_log',        label: 'Audit Logs',              icon: ScrollText },
  ];
  const empNavItems = [
    { id: 'employee_overview',   label: 'Dashboard',  icon: FolderKanban },
    { id: 'audit_log',           label: 'Audit Logs', icon: ScrollText },
  ];
  const navItems = isAdmin ? adminNavItems : (isSuperuser ? superuserNavItems : (isPM ? pmNavItems : empNavItems));

  /* Widths */
  const W_CLOSED = 56;
  const W_OPEN = 220;
  const w = expanded ? W_OPEN : W_CLOSED;

  /* Shared transition */
  const transition = 'all 0.22s cubic-bezier(0.4,0,0.2,1)';

  const handleMouseEnter = () => {
    setExpanded(true);
    document.documentElement.style.setProperty('--sidebar-width', `${W_OPEN}px`);
    onExpandChange?.(true);
  };

  const handleMouseLeave = () => {
    setExpanded(false);
    document.documentElement.style.setProperty('--sidebar-width', `${W_CLOSED}px`);
    onExpandChange?.(false);
  };

  return (
    <>
      {/* ── SIDEBAR ──────────────────────────────────────────────── */}
      <aside
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="no-print"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          bottom: 0,
          width: w,
          background: 'var(--navy)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          padding: '10px 8px 14px',
          gap: 2,
          zIndex: 50,
          transition,
          overflowX: 'hidden',
          overflowY: 'auto',
          boxShadow: expanded ? '4px 0 24px rgba(0,0,0,0.45)' : 'none',
        }}
      >

        {/* Logo Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 4px 12px',
            width: '100%',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            marginBottom: 6,
            flexShrink: 0,
          }}
        >
          {/* Icon */}
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: 'linear-gradient(135deg,#eeb20d,#f2b50d)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              fontWeight: 900,
              color: 'var(--navy)',
              fontSize: 15,
              letterSpacing: '-0.5px',
            }}
          >
            P
          </div>

          {/* Label — only visible when expanded */}
          <div
            style={{
              opacity: expanded ? 1 : 0,
              transform: expanded ? 'translateX(0)' : 'translateX(-6px)',
              transition,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 13, lineHeight: 1.2 }}>PulsePM</div>
            <div style={{ color: '#eeb20d', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>AI Core</div>
          </div>
        </div>

        {/* Nav Items */}
        {navItems.map(item => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const accent = item.highlight ? '#eeb20d' : undefined;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              title={!expanded ? item.label : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                width: '100%',
                padding: '9px 8px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                background: isActive ? 'rgba(238,178,13,0.15)' : 'transparent',
                color: isActive ? '#eeb20d' : accent || 'rgba(255,255,255,0.55)',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: isActive ? 600 : 500,
                textAlign: 'left',
                transition,
                flexShrink: 0,
                whiteSpace: 'nowrap',
                boxSizing: 'border-box',
              }}
              onMouseEnter={e => {
                if (!isActive) e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              }}
              onMouseLeave={e => {
                if (!isActive) e.currentTarget.style.background = 'transparent';
              }}
            >
              {/* Icon — always visible */}
              <span style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', width: 20 }}>
                <Icon size={18} color={isActive ? '#eeb20d' : (accent || 'rgba(255,255,255,0.55)')} />
              </span>

              {/* Label — slide-in on expand */}
              <span
                style={{
                  opacity: expanded ? 1 : 0,
                  maxWidth: expanded ? 160 : 0,
                  overflow: 'hidden',
                  transition,
                  display: 'inline-block',
                  pointerEvents: 'none',
                }}
              >
                {item.label}
              </span>
            </button>
          );
        })}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {!isSuperuser && !isAdmin && (
          <>
            {/* Divider */}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', width: '100%', marginBottom: 6 }} />

            {/* User Profile Row */}
            <div style={{ width: '100%', position: 'relative' }}>
              <div
                onClick={() => onSelectTab('personal_profile')}
                title={!expanded ? `${user?.full_name} - View Profile` : "View Personal Profile"}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  width: '100%',
                  padding: '7px 8px',
                  borderRadius: 6,
                  background: activeTab === 'personal_profile' ? 'rgba(238,178,13,0.18)' : 'transparent',
                  border: activeTab === 'personal_profile' ? '1px solid rgba(238,178,13,0.3)' : '1px solid transparent',
                  cursor: 'pointer',
                  transition,
                  boxSizing: 'border-box',
                }}
                onMouseEnter={e => {
                  if (activeTab !== 'personal_profile') e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                }}
                onMouseLeave={e => {
                  if (activeTab !== 'personal_profile') e.currentTarget.style.background = 'transparent';
                }}
              >
                {/* Small Avatar icon visible in both collapsed and expanded states */}
                <span
                  style={{
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: activeTab === 'personal_profile' ? '#eeb20d' : 'rgba(255,255,255,0.16)',
                    color: activeTab === 'personal_profile' ? '#081122' : '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    overflow: 'hidden',
                    border: activeTab === 'personal_profile' ? '1.5px solid #eeb20d' : '1px solid rgba(255,255,255,0.2)',
                  }}
                >
                  {user?.avatar_url ? (
                    <img
                      src={user.avatar_url}
                      alt={user?.full_name || 'User'}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    user?.full_name ? user.full_name.charAt(0).toUpperCase() : 'U'
                  )}
                </span>

                <span
                  style={{
                    opacity: expanded ? 1 : 0,
                    maxWidth: expanded ? 130 : 0,
                    overflow: 'hidden',
                    transition,
                    textAlign: 'left',
                  }}
                >
                  <div style={{ color: '#fff', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 120 }}>
                    {user?.full_name}
                  </div>
                  <div style={{ color: '#eeb20d', fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {user?.user_type === 'pm' ? '🛡 PM' : '👤 Contributor'}
                  </div>
                </span>
              </div>
            </div>
          </>
        )}
      </aside>

      {/* ── CONTENT OFFSET SPACER ─────────────────────────────────── */}
      {/* Dynamically matches sidebar width with matching transition to squeeze the page smoothly */}
      <div
        style={{
          width: w,
          flexShrink: 0,
          transition: 'width 0.22s cubic-bezier(0.4,0,0.2,1)',
        }}
      />
    </>
  );
}

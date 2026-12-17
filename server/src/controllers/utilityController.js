import crypto from 'crypto';
import db from '../db/database.js';

const FEATURE_META = {
  copilot_employee: { label: 'Ask AI Copilot (Contributor)' },
  copilot_pm: { label: 'Ask AI Copilot (Project Manager)' },
  copilot_superuser: { label: 'Ask AI Copilot (Superuser)' },
  executive_deck: { label: 'Executive Deck Generator' },
  employee_360: { label: 'Employee 360° Analytics' },
  ai_summary_hub: { label: 'AI Summary Hub' },
  voice_standup: { label: 'Voice Standup Parser' },
};

const ROLE_LABELS = {
  superuser: 'Superuser',
  pm: 'Project Manager',
  employee: 'Contributor',
};

function getServerKeyMask() {
  const raw = String(process.env.GEMINI_API_KEY || '').trim();
  if (!raw) return { fingerprint: 'unconfigured', masked: 'Not Configured' };
  const fingerprint = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);
  const tail = raw.length >= 4 ? raw.slice(-4) : raw;
  return { fingerprint, masked: `GEMINI_...${tail}` };
}

function getTzModifier(tzOffsetMinutes) {
  if (tzOffsetMinutes !== undefined && tzOffsetMinutes !== '') {
    const tzNum = Number(tzOffsetMinutes);
    if (Number.isFinite(tzNum) && Math.abs(tzNum) <= 840) {
      const shiftMins = Math.trunc(-tzNum);
      return `${shiftMins >= 0 ? '+' : ''}${shiftMins} minutes`;
    }
  }
  return 'localtime';
}

function pct(part, whole) {
  if (!whole || whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/**
 * Organization-wise Utility Tracker (Superuser access).
 * Strictly anonymized: never returns PM names, PM emails, contributor names,
 * project titles, or raw Gemini API keys.
 */
export const getUtilityTracker = (req, res) => {
  try {
    const tzModifier = getTzModifier(req.query?.tzOffsetMinutes);
    const dailyQuotaLimit = Math.max(1, Number(process.env.GEMINI_DAILY_QUOTA || 500));
    const currentOrgId = req.user?.organization_id != null ? Number(req.user.organization_id) : null;
    const activeServerKey = getServerKeyMask();

    const organizations = db.prepare(`
      SELECT id, name, status, company_size, data_residency, created_at
      FROM organization
      ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, id ASC
    `).all(currentOrgId ?? -1);

    // Strictly select anonymized PM workspace ID + project count per organization (zero names/titles)
    const pmWorkspaceRows = db.prepare(`
      SELECT u.organization_id,
             (SELECT COUNT(*) FROM projects p WHERE p.manager_id = u.id) AS project_count
      FROM users u
      WHERE u.user_type = 'pm' AND u.organization_id IS NOT NULL
      ORDER BY u.organization_id ASC, u.id ASC
    `).all();

    // Unassigned projects fallback count if any legacy rows lack manager_id in users
    const orgProjectCountRows = db.prepare(`
      SELECT organization_id, COUNT(*) AS total_projects
      FROM projects
      WHERE organization_id IS NOT NULL
      GROUP BY organization_id
    `).all();
    const orgProjectCountMap = new Map(orgProjectCountRows.map(r => [Number(r.organization_id), Number(r.total_projects || 0)]));

    const pmWorkspacesByOrg = new Map();
    pmWorkspaceRows.forEach((row) => {
      const oid = Number(row.organization_id);
      if (!pmWorkspacesByOrg.has(oid)) pmWorkspacesByOrg.set(oid, []);
      const list = pmWorkspacesByOrg.get(oid);
      const slotNumber = list.length + 1;
      list.push({
        slot_number: slotNumber,
        slot_label: `PM Workspace #${slotNumber}`,
        project_count: Number(row.project_count || 0),
      });
    });

    // AI usage per org (today + all-time)
    const orgUsageRows = db.prepare(`
      SELECT
        organization_id,
        COUNT(*) AS requests_total,
        SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN 1 ELSE 0 END) AS requests_today,
        COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens_total,
        COALESCE(SUM(output_tokens), 0) AS output_tokens_total,
        COALESCE(SUM(total_tokens), 0) AS tokens_total,
        COALESCE(SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN total_tokens ELSE 0 END), 0) AS tokens_today,
        COALESCE(AVG(latency_ms), 0) AS avg_latency_ms
      FROM ai_usage_logs
      WHERE organization_id IS NOT NULL
      GROUP BY organization_id
    `).all(tzModifier, tzModifier, tzModifier, tzModifier);

    const orgUsageMap = new Map(orgUsageRows.map(r => [Number(r.organization_id), r]));

    // Feature breakdown per org
    const featureRows = db.prepare(`
      SELECT
        organization_id,
        feature,
        COUNT(*) AS requests_total,
        SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN 1 ELSE 0 END) AS requests_today,
        COALESCE(SUM(total_tokens), 0) AS tokens_total,
        COALESCE(SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN total_tokens ELSE 0 END), 0) AS tokens_today
      FROM ai_usage_logs
      WHERE organization_id IS NOT NULL
      GROUP BY organization_id, feature
      ORDER BY requests_total DESC, tokens_total DESC
    `).all(tzModifier, tzModifier, tzModifier, tzModifier);

    const featuresByOrg = new Map();
    featureRows.forEach((row) => {
      const oid = Number(row.organization_id);
      if (!featuresByOrg.has(oid)) featuresByOrg.set(oid, []);
      featuresByOrg.get(oid).push(row);
    });

    // Role breakdown per org
    const roleRows = db.prepare(`
      SELECT
        organization_id,
        COALESCE(user_type, 'unknown') AS user_type,
        COUNT(*) AS requests_total,
        SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN 1 ELSE 0 END) AS requests_today,
        COALESCE(SUM(total_tokens), 0) AS tokens_total
      FROM ai_usage_logs
      WHERE organization_id IS NOT NULL
      GROUP BY organization_id, COALESCE(user_type, 'unknown')
      ORDER BY requests_total DESC
    `).all(tzModifier, tzModifier);

    const rolesByOrg = new Map();
    roleRows.forEach((row) => {
      const oid = Number(row.organization_id);
      if (!rolesByOrg.has(oid)) rolesByOrg.set(oid, []);
      rolesByOrg.get(oid).push(row);
    });

    // API key masked breakdown per org
    const keyRows = db.prepare(`
      SELECT
        organization_id,
        COALESCE(api_key_masked, 'Not Recorded') AS api_key_masked,
        COALESCE(api_key_fingerprint, 'unknown') AS api_key_fingerprint,
        COUNT(*) AS requests_total,
        SUM(CASE WHEN DATE(datetime(created_at, ?)) = DATE(datetime('now', ?)) THEN 1 ELSE 0 END) AS requests_today,
        COALESCE(SUM(total_tokens), 0) AS tokens_total
      FROM ai_usage_logs
      WHERE organization_id IS NOT NULL
      GROUP BY organization_id, COALESCE(api_key_fingerprint, 'unknown'), COALESCE(api_key_masked, 'Not Recorded')
      ORDER BY requests_total DESC
    `).all(tzModifier, tzModifier);

    const keysByOrg = new Map();
    keyRows.forEach((row) => {
      const oid = Number(row.organization_id);
      if (!keysByOrg.has(oid)) keysByOrg.set(oid, []);
      keysByOrg.get(oid).push(row);
    });

    // 7-day daily usage trend per org
    const dailyRows = db.prepare(`
      SELECT
        organization_id,
        DATE(datetime(created_at, ?)) AS usage_date,
        COUNT(*) AS requests,
        COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
        COALESCE(SUM(output_tokens), 0) AS output_tokens,
        COALESCE(SUM(total_tokens), 0) AS total_tokens
      FROM ai_usage_logs
      WHERE organization_id IS NOT NULL
        AND DATE(datetime(created_at, ?)) >= DATE(datetime('now', ?), '-6 days')
      GROUP BY organization_id, DATE(datetime(created_at, ?))
      ORDER BY usage_date DESC
    `).all(tzModifier, tzModifier, tzModifier, tzModifier);

    const dailyByOrg = new Map();
    dailyRows.forEach((row) => {
      const oid = Number(row.organization_id);
      if (!dailyByOrg.has(oid)) dailyByOrg.set(oid, []);
      dailyByOrg.get(oid).push(row);
    });

    const grandRequestsTotal = orgUsageRows.reduce((s, r) => s + Number(r.requests_total || 0), 0);
    const grandRequestsToday = orgUsageRows.reduce((s, r) => s + Number(r.requests_today || 0), 0);
    const grandTokensTotal = orgUsageRows.reduce((s, r) => s + Number(r.tokens_total || 0), 0);
    const grandTokensToday = orgUsageRows.reduce((s, r) => s + Number(r.tokens_today || 0), 0);

    const orgRecords = organizations.map((org) => {
      const oid = Number(org.id);
      const pmWorkspaces = pmWorkspacesByOrg.get(oid) || [];
      const sumPmProjects = pmWorkspaces.reduce((s, w) => s + Number(w.project_count || 0), 0);
      const totalProjects = Math.max(sumPmProjects, orgProjectCountMap.get(oid) || 0);

      const uStats = orgUsageMap.get(oid) || {};
      const requestsTotal = Number(uStats.requests_total || 0);
      const requestsToday = Number(uStats.requests_today || 0);
      const tokensTotal = Number(uStats.tokens_total || 0);
      const tokensToday = Number(uStats.tokens_today || 0);

      const shareDenominatorTokens = grandTokensTotal > 0 ? grandTokensTotal : 0;
      const apiKeySharePct = shareDenominatorTokens > 0
        ? pct(tokensTotal, shareDenominatorTokens)
        : pct(requestsTotal, grandRequestsTotal);

      const dailyQuotaPct = Math.min(100, pct(requestsToday, dailyQuotaLimit));

      const rawFeatures = featuresByOrg.get(oid) || [];
      const featureMap = new Map(rawFeatures.map((f) => [f.feature, f]));
      const allFeatureKeys = Array.from(new Set([...Object.keys(FEATURE_META), ...rawFeatures.map((f) => f.feature)]));
      const featureBreakdown = allFeatureKeys.map((key) => {
        const f = featureMap.get(key);
        const fTokens = Number(f?.tokens_total || 0);
        const fReqs = Number(f?.requests_total || 0);
        return {
          feature: key,
          label: FEATURE_META[key]?.label || key,
          requests_today: Number(f?.requests_today || 0),
          requests_total: fReqs,
          tokens_today: Number(f?.tokens_today || 0),
          tokens_total: fTokens,
          share_pct: tokensTotal > 0
            ? pct(fTokens, tokensTotal)
            : pct(fReqs, requestsTotal),
        };
      }).sort((a, b) => (b.tokens_total - a.tokens_total) || (b.requests_total - a.requests_total) || a.label.localeCompare(b.label));

      const rawRoles = rolesByOrg.get(oid) || [];
      const roleMap = new Map(rawRoles.map((r) => [r.user_type, r]));
      const allRoleKeys = Array.from(new Set([...Object.keys(ROLE_LABELS), ...rawRoles.map((r) => r.user_type)]));
      const roleBreakdown = allRoleKeys.map((roleKey) => {
        const r = roleMap.get(roleKey);
        const rTokens = Number(r?.tokens_total || 0);
        const rReqs = Number(r?.requests_total || 0);
        return {
          role_key: roleKey,
          role_label: ROLE_LABELS[roleKey] || roleKey,
          requests_today: Number(r?.requests_today || 0),
          requests_total: rReqs,
          tokens_total: rTokens,
          share_pct: tokensTotal > 0
            ? pct(rTokens, tokensTotal)
            : pct(rReqs, requestsTotal),
        };
      }).sort((a, b) => (b.tokens_total - a.tokens_total) || (b.requests_total - a.requests_total) || a.role_label.localeCompare(b.role_label));

      const keyBreakdown = (keysByOrg.get(oid) || []).map((k) => ({
        api_key_masked: k.api_key_masked,
        api_key_fingerprint: k.api_key_fingerprint,
        requests_today: Number(k.requests_today || 0),
        requests_total: Number(k.requests_total || 0),
        tokens_total: Number(k.tokens_total || 0),
      }));

      return {
        organization_id: oid,
        organization_name: org.name,
        status: org.status || 'active',
        is_current_org: currentOrgId != null && oid === currentOrgId,
        pm_workspace_count: pmWorkspaces.length,
        pm_workspaces: pmWorkspaces,
        total_projects: totalProjects,
        requests_today: requestsToday,
        requests_total: requestsTotal,
        tokens_today: tokensToday,
        tokens_total: tokensTotal,
        prompt_tokens_total: Number(uStats.prompt_tokens_total || 0),
        output_tokens_total: Number(uStats.output_tokens_total || 0),
        avg_latency_ms: Math.round(Number(uStats.avg_latency_ms || 0)),
        daily_quota_limit: dailyQuotaLimit,
        daily_quota_pct: dailyQuotaPct,
        api_key_share_pct: apiKeySharePct,
        feature_breakdown: featureBreakdown,
        role_breakdown: roleBreakdown,
        api_key_breakdown: keyBreakdown,
        daily_trend: dailyByOrg.get(oid) || [],
      };
    });

    const summary = {
      total_organizations: orgRecords.length,
      total_pm_workspaces: orgRecords.reduce((s, o) => s + o.pm_workspace_count, 0),
      total_projects: orgRecords.reduce((s, o) => s + o.total_projects, 0),
      requests_today: grandRequestsToday,
      requests_total: grandRequestsTotal,
      tokens_today: grandTokensToday,
      tokens_total: grandTokensTotal,
      daily_quota_limit: dailyQuotaLimit,
      active_api_key_masked: activeServerKey.masked,
    };

    res.json({
      organizations: orgRecords,
      summary,
    });
  } catch (err) {
    console.error('Get utility tracker error:', err);
    res.status(500).json({ error: err.message });
  }
};

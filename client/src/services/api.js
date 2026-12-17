import { getAuthToken, clearAuthToken } from '../utils/tabSession';

const API_BASE = '/api';

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/auth/login',
  '/auth/check-role',
  '/auth/set-permanent-password',
  '/auth/users',
]);

let hasDispatchedSessionExpired = false;

function getHeaders() {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Safely parse a Fetch Response body without throwing SyntaxError on empty/non-JSON payloads.
 */
async function parseResponseBody(res) {
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    return null;
  }
  try {
    return JSON.parse(rawText);
  } catch {
    return { rawText };
  }
}

async function request(endpoint, options = {}) {
  const cleanEndpoint = String(endpoint || '').split('?')[0];
  const isPublicAuth = PUBLIC_AUTH_ENDPOINTS.has(cleanEndpoint);
  const currentToken = getAuthToken();

  if (currentToken) {
    hasDispatchedSessionExpired = false;
  } else if (!isPublicAuth && !options.skipSessionExpired) {
    // Avoid firing background 401 polls repeatedly while awaiting re-authentication
    throw new Error('session_expired');
  }

  const url = `${API_BASE}${endpoint}`;
  const config = {
    ...options,
    headers: {
      ...getHeaders(),
      ...(options.headers || {})
    }
  };

  try {
    const res = await fetch(url, config);
    const data = await parseResponseBody(res);

    if (res.status === 401) {
      clearAuthToken();
      if (!options.skipSessionExpired && !isPublicAuth && cleanEndpoint !== '/auth/me') {
        if (!hasDispatchedSessionExpired) {
          hasDispatchedSessionExpired = true;
          window.dispatchEvent(new CustomEvent('session_expired'));
        }
      }
      throw new Error(data?.error || 'session_expired');
    }

    if (!res.ok) {
      if (data?.error) {
        throw new Error(data.error);
      }
      if (res.status >= 500) {
        throw new Error('Unable to reach the backend server or server returned an empty response. Please ensure the backend service is running.');
      }
      throw new Error(`Server request failed (HTTP ${res.status})`);
    }

    if (!data || typeof data !== 'object' || 'rawText' in data) {
      throw new Error('Server returned an unexpected empty or non-JSON response.');
    }

    return data;
  } catch (err) {
    console.error(`API Error [${endpoint}]:`, err);
    throw err;
  }
}

export const api = {
  auth: {
    login: (email, password) => request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: String(email).trim().toLowerCase(), password })
    }),
    getMe: () => request('/auth/me', { skipSessionExpired: true }),
    getUsers: () => request('/auth/users'),
    changePassword: (password) => request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ password })
    }),
    setPermanentPassword: (email, initialPassword, newPassword) => request('/auth/set-permanent-password', {
      method: 'POST',
      body: JSON.stringify({ email: String(email).trim().toLowerCase(), initial_password: initialPassword, new_password: newPassword })
    })
  },
  employees: {
    getAll: () => request('/employees'),
    getPool: () => request('/employees/pool'),
    assignFromPool: (userId) => request('/employees/assign', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId })
    }),
    create: (data) => request('/employees', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    update: (id, data) => request(`/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    getProjects: (id) => request(`/employees/${id}/projects`),
    getAnalytics: (id) => request(`/employees/${id}/analytics`),
    generateAnalytics: (id, payload = {}) => request(`/employees/${id}/analytics`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
    remove: (id) => request(`/employees/${id}`, { method: 'DELETE' }),
    getMyWarnings: () => request('/employees/my/warnings'),
    sendWarning: (id, data) => request(`/employees/${id}/warnings`, {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },
  pms: {
    getAll: () => request('/pms'),
    getProjects: (id) => request(`/pms/${id}/projects`),
    getWorkforce: (id) => request(`/pms/${id}/workforce`),
    create: (data) => request('/pms', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    update: (id, data) => request(`/pms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    remove: (id) => request(`/pms/${id}`, { method: 'DELETE' })
  },
  organizationWorkforce: {
    getAll: () => request('/organization-workforce'),
    create: (data) => request('/organization-workforce', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    update: (id, data) => request(`/organization-workforce/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    remove: (id) => request(`/organization-workforce/${id}`, { method: 'DELETE' })
  },
  auditLogs: {
    getAll: (params = {}) => {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          qs.append(k, String(v));
        }
      });
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return request(`/audit-logs${query}`);
    }
  },
  projects: {
    getAll: () => request('/projects'),
    getAllTasks: () => request('/projects/all/tasks'),
    getById: (id) => request(`/projects/${id}`),
    getWorkspaceTasks: (projectId) => request(`/workspaces/${projectId}/tasks`),
    create: (data) => request('/projects', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    update: (id, data) => request(`/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    delete: (id) => request(`/projects/${id}`, {
      method: 'DELETE'
    }),
    createTask: (projectId, data) => request(`/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    addMember: (projectId, userId) => request(`/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId })
    }),
    removeMember: (projectId, userId) => request(`/projects/${projectId}/members/${userId}`, {
      method: 'DELETE'
    }),
    getMessages: (projectId, options = {}) => {
      const params = new URLSearchParams();
      if (options.afterId > 0) params.append('afterId', String(options.afterId));
      if (options.infoMessageId > 0) params.append('infoMessageId', String(options.infoMessageId));
      const query = params.toString() ? `?${params.toString()}` : '';
      return request(`/projects/${projectId}/messages${query}`);
    },
    getUnreadCount: (projectId, lastReadId = 0) => request(`/projects/${projectId}/messages/unread-count?lastReadId=${encodeURIComponent(lastReadId)}`),
    sendMessage: (projectId, data) => request(`/projects/${projectId}/messages`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    markMessagesSeen: (projectId, messageIds) => request(`/projects/${projectId}/messages/seen`, {
      method: 'POST',
      body: JSON.stringify({ messageIds })
    }),
    createWorkspaceTask: (projectId, data) => request(`/workspaces/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    updateWorkspaceTask: (projectId, taskId, data) => request(`/workspaces/${projectId}/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    deleteWorkspaceTask: (projectId, taskId) => request(`/workspaces/${projectId}/tasks/${taskId}`, {
      method: 'DELETE'
    }),
    syncWorkspaceTasks: (projectId, tasks) => request(`/workspaces/${projectId}/tasks/sync`, {
      method: 'POST',
      body: JSON.stringify({ tasks })
    }),
    updateSprint: (projectId, payload) => request(`/projects/${projectId}/sprint`, {
      method: 'PUT',
      body: JSON.stringify(payload || {})
    }),
    getSprintArchives: (projectId) => request(`/projects/${projectId}/sprint-archives`),
    archiveSprint: (projectId, payload) => request(`/projects/${projectId}/sprint-archives`, {
      method: 'POST',
      body: JSON.stringify(payload || {})
    }),
    getExecutiveReport: (projectId, payload) => request(`/projects/${projectId}/executive-sprint-report`, {
      method: 'POST',
      body: JSON.stringify(payload || {})
    })
  },
  tasks: {
    getMyTasks: () => request('/tasks/my')
  },
  dailyLogs: {
    submit: (taskId, data) => request(`/tasks/${taskId}/daily-log`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    getMyLogs: (projectId) => {
      const params = new URLSearchParams();
      if (projectId && projectId !== 'all') params.append('projectId', projectId);
      const query = params.toString() ? `?${params.toString()}` : '';
      return request(`/daily-logs/my${query}`);
    },
    getProjectMatrix: (projectId, dateFrom, dateTo) => {
      const params = new URLSearchParams();
      if (dateFrom) params.append('date_from', dateFrom);
      if (dateTo) params.append('date_to', dateTo);
      const query = params.toString() ? `?${params.toString()}` : '';
      return request(`/projects/${projectId}/matrix${query}`);
    },
    getFleetMatrix: (dateFrom, dateTo) => {
      const params = new URLSearchParams();
      if (dateFrom) params.append('date_from', dateFrom);
      if (dateTo) params.append('date_to', dateTo);
      const query = params.toString() ? `?${params.toString()}` : '';
      return request(`/matrix/fleet${query}`);
    },
    getActiveBlockers: () => request('/daily-logs/active-blockers'),
    parseVoiceStandup: (transcript, tasks = []) => request('/daily-logs/parse-voice', {
      method: 'POST',
      body: JSON.stringify({ transcript, tasks })
    })
  },
  ai: {
    summarize: (payload) => request('/ai/summarize', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
  },
  copilot: {
    ask: (endpoint, message, history = []) => request(endpoint, {
      method: 'POST',
      body: JSON.stringify({ message, history })
    })
  },
  admin: {
    getOrganizations: () => request('/admin/organizations'),
    getOrganizationDetails: (orgId) => request(`/admin/organizations/${orgId}`),
    createOrganization: (payload) => request('/admin/organizations', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
    updateOrganization: (orgId, payload) => request(`/admin/organizations/${orgId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  },
  utility: {
    getTracker: (tzOffsetMinutes = new Date().getTimezoneOffset()) => {
      const params = new URLSearchParams();
      if (tzOffsetMinutes !== undefined && tzOffsetMinutes !== null) {
        params.append('tzOffsetMinutes', String(tzOffsetMinutes));
      }
      return request(`/utility-tracker?${params.toString()}`);
    },
  },
  profile: {
    getMe: () => request('/profile/me', { cache: 'no-store' }),
    getByUserId: (userId) => request(`/profile/${userId}`, { cache: 'no-store' }),
    updateMe: (data) => request('/profile/me', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    downloadResume: async () => {
      const token = getAuthToken();
      const response = await fetch(`${API_BASE}/profile/resume/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) throw new Error('Failed to download resume');
      return await response.blob();
    }
  }
};


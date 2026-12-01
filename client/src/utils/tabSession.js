/**
 * Per-tab browser session storage helper.
 * Keeps auth credentials (token, user) and navigation/workspace state isolated per browser tab
 * so simultaneous logins or independent project tabs never overwrite each other.
 */

const AUTH_TOKEN_KEY = 'pulsepm_token';
const AUTH_USER_KEY = 'pulsepm_user';

const TAB_SESSION_KEYS = [
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  'pmpulse_active_workspace',
  'pmpulse_active_tab',
  'pmpulse_active_view',
  'pmpulse_active_subview',
  'pmpulse_employee_active_view',
  'pmpulse_selected_project_id',
  'pmpulse_selected_360_employee_id'
];

export function getTabItem(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setTabItem(key, value) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function removeTabItem(key) {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}

export function getAuthToken() {
  return getTabItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token) {
  if (token) {
    setTabItem(AUTH_TOKEN_KEY, token);
  } else {
    removeTabItem(AUTH_TOKEN_KEY);
  }
}

export function clearAuthToken() {
  removeTabItem(AUTH_TOKEN_KEY);
}

export function getStoredUser() {
  try {
    const raw = getTabItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(userObj) {
  if (!userObj) {
    removeTabItem(AUTH_USER_KEY);
    return;
  }
  try {
    setTabItem(AUTH_USER_KEY, JSON.stringify(userObj));
  } catch (err) {
    console.error('Failed to sync pulsepm_user in sessionStorage', err);
  }
}

export function clearStoredUser() {
  removeTabItem(AUTH_USER_KEY);
}

export function clearTabSession() {
  TAB_SESSION_KEYS.forEach(removeTabItem);
}

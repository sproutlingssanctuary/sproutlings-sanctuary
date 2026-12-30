/**
 * API helpers – all requests go through these functions.
 * Token is stored in localStorage and attached to every protected request.
 */

const BASE = '/api';

function getToken() {
  return localStorage.getItem('daycare_token');
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, { ...options, headers });
  if (res.status === 401) {
    localStorage.removeItem('daycare_token');
    localStorage.removeItem('daycare_user');
    window.location.reload();
    return null;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

// ─── Auth ────────────────────────────────────────────────────────────────────
export async function login(username, password) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (data.must_change) return data; // not signed in until a new password is chosen
  keepLogin(data);
  return data;
}

function keepLogin({ token, user }) {
  localStorage.setItem('daycare_token', token);
  localStorage.setItem('daycare_user', JSON.stringify(user));
}

// First sign-in with the starter password: choose a new one, then sign in
export async function chooseFirstPassword({ token, user }, newPassword) {
  const res = await fetch(`${BASE}/staff/${user.id}/password`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ newPassword }),
  });
  const data = await res.json().catch(() => ({ error: 'Could not save. Please try again.' }));
  if (!res.ok) throw new Error(data.error);
  keepLogin({ token: data.token, user });
}

export function logout() {
  localStorage.removeItem('daycare_token');
  localStorage.removeItem('daycare_user');
}

export function getCurrentUser() {
  try { return JSON.parse(localStorage.getItem('daycare_user')); } catch { return null; }
}

// ─── Children ────────────────────────────────────────────────────────────────
export const getChildrenFull  = () => request('/children/full');
export const addChild    = (data) => request('/children', { method: 'POST', body: JSON.stringify(data) });
export const updateChild = (id, data) => request(`/children/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteChild = (id) => request(`/children/${id}`, { method: 'DELETE' });

// ─── Kiosk ───────────────────────────────────────────────────────────────────
export const kioskSearch = (q) => request(`/kiosk/search?q=${encodeURIComponent(q)}`);
export const kioskCount  = () => request('/kiosk/count');
export const kioskOpen   = (childId, pin) => request('/kiosk/open', { method: 'POST', body: JSON.stringify({ childId, pin }) });
export const checkIn     = (childId, who, pin) => request('/attendance/checkin', { method: 'POST', body: JSON.stringify({ childId, who, pin }) });
export const checkOut    = (childId, who, pin) => request('/attendance/checkout', { method: 'POST', body: JSON.stringify({ childId, who, pin }) });
export const getToday    = () => request('/attendance/today');
export const deleteAttendance = (id) => request(`/attendance/${id}`, { method: 'DELETE' });

// ─── Attendance ──────────────────────────────────────────────────────────────
export const addPastAttendance = (data) => request('/attendance/manual', { method: 'POST', body: JSON.stringify(data) });
export const autoSignOut = () => request('/attendance/auto-signout');
export const recordPickup = (id, data) => request(`/attendance/${id}/pickup`, { method: 'POST', body: JSON.stringify(data) });
export const updateAttendance = (id, data) => request(`/attendance/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const getHistory  = (params = {}) => {
  const q = new URLSearchParams(params).toString();
  return request(`/attendance/history?${q}`);
};

export const exportCSV = async (params = {}) => {
  const q = new URLSearchParams(params).toString();
  const token = getToken();
  const url = `${BASE}/reports/attendance-csv?${q}`;
  
  const res = await fetch(url, {
    headers: token ? { 'Authorization': `Bearer ${token}` } : {},
  });
  
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Download failed' }));
    throw new Error(err.error || 'Download failed');
  }
  
  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `attendance_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(blobUrl);
};
// ─── Daily Logs ──────────────────────────────────────────────────────────────
export const getLogs  = (params = {}) => {
  const q = new URLSearchParams(params).toString();
  return request(`/logs?${q}`);
};
export const addLog    = (data) => request('/logs', { method: 'POST', body: JSON.stringify(data) });
export const deleteLog = (id)   => request(`/logs/${id}`, { method: 'DELETE' });

// ─── Staff ───────────────────────────────────────────────────────────────────
export const getStaff    = ()     => request('/staff');
export const addStaff    = (data) => request('/staff', { method: 'POST', body: JSON.stringify(data) });
export const deleteStaff = (id)   => request(`/staff/${id}`, { method: 'DELETE' });
export const getOutdoor = () => request('/outdoor');
export const saveOutdoor = (date, data) => request(`/outdoor/${date}`, { method: 'PUT', body: JSON.stringify(data) });
export const saveOutdoorDays = (data) => request('/outdoor/days', { method: 'POST', body: JSON.stringify(data) });
export const deleteOutdoor = (date) => request(`/outdoor/${date}`, { method: 'DELETE' });
export const getDrills = () => request('/drills');
export const addDrill = (data) => request('/drills', { method: 'POST', body: JSON.stringify(data) });
export const importDrills = (drills) => request('/drills/import', { method: 'POST', body: JSON.stringify({ drills }) });
export const updateDrill = (id, data) => request(`/drills/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteDrill = (id) => request(`/drills/${id}`, { method: 'DELETE' });
export const getDiapers = (params = {}) => request(`/diapers?${new URLSearchParams(params)}`);
export const addDiaper = (data) => request('/diapers', { method: 'POST', body: JSON.stringify(data) });
export const deleteDiaper = (id) => request(`/diapers/${id}`, { method: 'DELETE' });
export const getTransitions = () => request('/transitions');
export const addTransition = (data) => request('/transitions', { method: 'POST', body: JSON.stringify(data) });
export const updateTransition = (id, data) => request(`/transitions/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteTransition = (id) => request(`/transitions/${id}`, { method: 'DELETE' });
export const markAbsent = (childId) => request('/attendance/absent', { method: 'POST', body: JSON.stringify({ childId }) });
export const getAbsentToday = () => request('/attendance/absent-today');

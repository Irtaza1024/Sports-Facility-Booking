/* The only place that talks to the server. Every call goes through api().
   The login token is kept in memory and in sessionStorage (cleared when the tab closes) and is sent as
   "Authorization: Bearer <token>". It is not a cookie, so other websites cannot make the browser send it (no CSRF). */
const BASE = import.meta.env.VITE_API_URL || '';
const TOKEN_KEY = 'sfb.token';

let token = null;
let onUnauthorized = () => {};

try { token = sessionStorage.getItem(TOKEN_KEY); } catch { token = null; }

export const getToken = () => token;
export function setToken(value) {
  token = value || null;
  try { value ? sessionStorage.setItem(TOKEN_KEY, value) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage may be blocked */ }
}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(status, message, fields = {}, data = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  const url = new URL(`${BASE}/api${path}`, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const init = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running, then retry.');
  }
  if (response.status === 204) return null;
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    if (response.status === 401 && token) onUnauthorized();      // the token expired or is no longer valid
    throw new ApiError(response.status, data?.error || 'Request failed.', data?.fields, data || {});
  }
  if (!data || typeof data !== 'object') throw new ApiError(response.status, 'Unexpected server response.');
  return data;
}

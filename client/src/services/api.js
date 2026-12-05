import axios from 'axios';

const configuredApiBase = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = configuredApiBase
  ? (/\/api$/i.test(configuredApiBase) ? configuredApiBase : `${configuredApiBase}/api`)
  : '/api';
const API_ORIGIN = API_BASE.startsWith('http') ? new URL(API_BASE).origin : '';
const TOKEN_KEY = 'slms_token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

const api = axios.create({ baseURL: API_BASE, timeout: 30000 });

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let unauthorizedHandler = null;
export const onUnauthorized = (fn) => {
  unauthorizedHandler = fn;
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // Blob downloads return JSON errors as blobs - decode them so messages are readable.
    if (error.response?.data instanceof Blob && error.response.data.type?.includes('json')) {
      try {
        error.response.data = JSON.parse(await error.response.data.text());
      } catch {
        /* ignore */
      }
    }
    if (error.response?.status === 401 && tokenStore.get() && !error.config?.skipAuthRedirect) {
      tokenStore.clear();
      unauthorizedHandler?.();
    }
    return Promise.reject(error);
  },
);

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (error?.message === 'Network Error') return 'Cannot reach the server. Check your internet connection.';
  return fallback;
}

export function getFieldErrors(error) {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return {};
  return Object.fromEntries(list.map((e) => [e.field, e.message]));
}

export const getErrorCode = (error) => error?.response?.data?.code;

/** Absolute URL for uploaded files (works when the API is on another origin). */
export function assetUrl(path) {
  if (!path) return null;
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  return `${API_ORIGIN}${path}`;
}

/** Downloads a file endpoint (PDF/Excel) with the auth header. */
export async function downloadFile(url, params = {}, fallbackName = 'download') {
  const response = await api.get(url, { params, responseType: 'blob' });
  const disposition = response.headers['content-disposition'] || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const name = match ? match[1] : fallbackName;
  const href = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Unwraps { success, data, pagination } responses. */
export const unwrap = (response) => response.data;

export default api;

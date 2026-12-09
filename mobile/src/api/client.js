import axios from 'axios';
import { API_ORIGIN, API_URL } from '../config';

let authToken = null;
export const setAuthToken = (token) => {
  authToken = token || null;
};
export const getAuthToken = () => authToken;

const api = axios.create({ baseURL: API_URL, timeout: 30000 });

api.interceptors.request.use((config) => {
  if (authToken) config.headers.Authorization = `Bearer ${authToken}`;
  return config;
});

let unauthorizedHandler = null;
/** Called when the server rejects the saved session (expired, revoked or account disabled). */
export const onUnauthorized = (fn) => {
  unauthorizedHandler = fn;
};

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && authToken && !error.config?.skipAuthRedirect) unauthorizedHandler?.();
    return Promise.reject(error);
  },
);

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (error?.message === 'Network Error' || error?.code === 'ERR_NETWORK') return "Can't reach the server. Check your internet connection.";
  return fallback;
}

export function getFieldErrors(error) {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return {};
  return Object.fromEntries(list.map((e) => [e.field, e.message]));
}

export const getErrorCode = (error) => error?.response?.data?.code;

/** Absolute URL for files the API serves (logos, photos). */
export function assetUrl(path) {
  if (!path) return null;
  if (/^(https?:|data:|blob:|file:)/i.test(path)) return path;
  return `${API_ORIGIN}${path}`;
}

/** Turns a picked image into a multipart field on both native and web. */
export function appendImage(form, field, asset) {
  if (!asset) return;
  if (asset.file) {
    form.append(field, asset.file); // web
    return;
  }
  const name = asset.fileName || `${field}.jpg`;
  const type = asset.mimeType || (name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
  form.append(field, { uri: asset.uri, name, type });
}

export default api;

const isRetryable = (error) => !error?.response && (error?.code === 'ECONNABORTED' || error?.code === 'ERR_NETWORK' || error?.message === 'Network Error');

/**
 * Uploads a picked image (profile photo, library logo) as multipart/form-data through the API.
 * The API stores it in Supabase Storage; the app never talks to Supabase directly.
 * Slow connections get a long timeout and one automatic retry on network errors.
 */
export async function uploadImage(url, field, asset, { onProgress, method = 'put' } = {}) {
  const send = () => {
    const body = new FormData();
    appendImage(body, field, asset);
    return api.request({
      url,
      method,
      data: body,
      timeout: 120000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      },
    });
  };
  try {
    return (await send()).data;
  } catch (error) {
    if (!isRetryable(error)) throw error;
    onProgress?.(0);
    return (await send()).data;
  }
}

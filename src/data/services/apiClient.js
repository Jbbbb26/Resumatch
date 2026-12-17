import { supabase } from '../../../supabaseClient.js';

// Base URL of the Express API (server.js).
// - Local dev: leave VITE_API_URL empty; vite.config.js proxies /api to http://localhost:3000.
// - Deployed: set VITE_API_URL to the API service URL (e.g. https://resumatch-api.onrender.com)
//   BEFORE building, or leave it empty if the server serves the frontend from the same origin.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// Calls the API with the signed-in user's access token so the server can verify who is calling.
// options.timeoutMs stops waiting after that long and returns
// { success: false, code: 'TIMEOUT', retryable: true } instead of hanging.
export async function apiFetch(path, options = {}) {
  const { timeoutMs, ...fetchOptions } = options;
  const { data: { session } } = await supabase.auth.getSession();
  const headers = { 'Content-Type': 'application/json', ...(fetchOptions.headers || {}) };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...fetchOptions, headers, ...(controller && { signal: controller.signal }) });
  } catch {
    clearTimeout(timer);
    if (controller?.signal.aborted) {
      return { success: false, code: 'TIMEOUT', retryable: true, message: 'The server took too long to respond. Please try again.' };
    }
    return { success: false, message: 'Could not reach the server. Please try again.' };
  }
  clearTimeout(timer);

  try {
    return await response.json();
  } catch {
    return { success: false, message: `Server returned ${response.status}.` };
  }
}

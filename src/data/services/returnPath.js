// Remembers the page a signed-out visitor opened (e.g. a shared job link) so they
// land back on it after signing in, including after the Google sign-in redirect.
const KEY = 'returnTo';

const CANDIDATE_PATHS = [/^\/jobs\/[\w-]+$/, /^\/candidate-dashboard\/jobs\/[\w-]+$/];
const ANY_ROLE_PATHS = [/^\/companies\/[\w%-]+$/];

export function rememberReturnPath(path) {
  try { sessionStorage.setItem(KEY, path); } catch { /* storage unavailable */ }
}

export function peekReturnPath() {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}

/** Where to go after sign-in: the remembered page if this role may open it, else the dashboard. */
export function takeReturnPath(role, remembered = peekReturnPath()) {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  const dashboard = role === 'recruiter' ? '/recruiter-dashboard' : '/candidate-dashboard';
  if (!remembered) return dashboard;
  const allowed = ANY_ROLE_PATHS.some((pattern) => pattern.test(remembered))
    || (role === 'job_seeker' && CANDIDATE_PATHS.some((pattern) => pattern.test(remembered)));
  return allowed ? remembered : dashboard;
}

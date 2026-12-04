export const THEME_KEY = 'resumatch-theme';

export function readTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'dark'; }
  catch { return false; }
}

export function applyTheme(isDark) {
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.classList.toggle('light-mode', !isDark);
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light'); }
  catch { /* Storage can be disabled; the current page still changes theme. */ }
}

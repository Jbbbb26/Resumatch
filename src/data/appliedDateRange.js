// The "Applied" date filter on the applicant location heatmap (FR-MAP-05):
// a preset window (last N days) or a custom start/end date range.

const DAY = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' → local midnight in ms, or null when empty or not a real date. */
export function parseLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : null;
}

/** Today as 'YYYY-MM-DD' in local time, for the date inputs' max. */
export function todayInputValue(now = Date.now()) {
  const date = new Date(now);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The filter as { start, end, error }: start/end are ms bounds (null = open),
 * end is exclusive. `range` is a number of days ('0' = all time) or 'custom',
 * which uses `from`/`to` ('YYYY-MM-DD', both days included, either may be empty).
 */
export function appliedDateWindow({ range, from, to }, now = Date.now()) {
  if (range !== 'custom') {
    const days = Number(range) || 0;
    return { start: days ? now - days * DAY : null, end: null, error: '' };
  }
  const start = parseLocalDate(from);
  const lastDay = parseLocalDate(to);
  const end = lastDay == null ? null : new Date(lastDay).setDate(new Date(lastDay).getDate() + 1);
  if (start != null && end != null && start >= end) {
    return { start: null, end: null, error: 'The start date must be on or before the end date.' };
  }
  return { start, end, error: '' };
}

/** True when `appliedAt` falls inside the window from appliedDateWindow. */
export function isAppliedWithin(appliedAt, { start, end }) {
  if (start == null && end == null) return true;
  const time = new Date(appliedAt).getTime();
  if (Number.isNaN(time)) return false;
  return (start == null || time >= start) && (end == null || time < end);
}

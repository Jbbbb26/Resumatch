// Years of experience: what a job asks for, and how long a candidate has worked.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = `\\d{1,2}|${Object.keys(WORDS).join('|')}`;
const YEARS = new RegExp(`\\b(${NUMBER})\\s*(?:\\(\\d{1,2}\\)\\s*)?(?:\\+|plus\\b)?\\s*(?:(?:-|–|—|to\\b|or\\b)\\s*(?:${NUMBER})\\s*\\+?\\s*)?(?:-|\\s)?(?:years?|yrs?)\\b\\.?(.*)`, 'i');

/** "At least 1–2 years of experience in ..." → 1. Null when the line asks for no number of years. */
export function requiredYears(text) {
  const match = YEARS.exec(String(text ?? ''));
  if (!match) return null;
  // "18 years old", "4-year degree" and "two-year contract" are not experience.
  if (/^\s*(?:old|of age|degree|college|course|program|diploma|contract|bond|warranty)\b/i.test(match[2])) return null;
  if (!/\b(?:experience|background|hands[- ]on|work(?:ing|ed)?|practice|exposure)\b/i.test(text)
    && !/^['’]?\s*(?:of|in|as)\b/i.test(match[2])) return null;
  return WORDS[match[1].toLowerCase()] ?? Number(match[1]);
}

/** Months since year 0 for "2022", "2022-06", "06/2022", "June 2022" or "June 3, 2022". */
function monthIndex(value) {
  const text = String(value ?? '').trim().toLowerCase();
  const year = /\b(19|20)\d{2}\b/.exec(text);
  if (!year) return null;
  const named = MONTHS.findIndex((month) => new RegExp(`\\b${month}`).test(text));
  const numeric = /^(?:19|20)\d{2}[-/.](\d{1,2})\b/.exec(text)?.[1] ?? /^(\d{1,2})[-/.](?:\d{1,2}[-/.])?(?:19|20)\d{2}$/.exec(text)?.[1];
  const month = named >= 0 ? named : Number(numeric ?? 1) - 1;
  return Number(year[0]) * 12 + (month >= 0 && month < 12 ? month : 0);
}

/**
 * The months one job covered, or null when its dates cannot be read.
 * A blank end date means the job is current, as the profile page shows it.
 */
export function jobSpan({ startDate, endDate } = {}, now = new Date()) {
  const today = now.getFullYear() * 12 + now.getMonth();
  const start = monthIndex(startDate);
  const endText = String(endDate ?? '').trim();
  const end = !endText || /^(?:present|current|now|ongoing|to date)/i.test(endText) ? today : monthIndex(endText);
  if (start === null || end === null || start > today || end < start) return null;
  // "2024" to "2024" could be one month or twelve, so its length is unknown.
  if (start === end && /^\d{4}$/.test(endText)) return null;
  return [start, Math.min(end, today)];
}

/** Total years covered by the spans. Jobs held at the same time are counted once. */
export function yearsCovered(spans) {
  let months = 0;
  let reached = -Infinity;
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    months += Math.max(0, end - Math.max(start, reached));
    reached = Math.max(reached, end);
  }
  return Math.round((months / 12) * 10) / 10;
}

import { validateLocation, validateOptionalText, validatePhone, validateRequiredText, validateWebUrl } from './validation.js';

const workDateParts = (value) => {
  const match = /^(\d{4})(?:-(\d{2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2] || 1);
  if (year < 1900 || year > new Date().getFullYear() + 1 || month < 1 || month > 12) return null;
  return { year, month, hasMonth: Boolean(match[2]) };
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Turn a work date written in words ("October 2024", "Oct. 2024", "10/2024",
 * "Present") into the YYYY or YYYY-MM form the profile editor accepts.
 * An ongoing job ("Present", "Current") becomes '', which the profile shows as Present.
 * Anything it can't read is returned unchanged, so validation can point it out.
 */
export function normalizeWorkDate(value) {
  const text = String(value ?? '').trim();
  if (!text || /^\d{4}(-\d{2})?$/.test(text)) return text;
  if (/^(present|current|now|to date|ongoing)$/i.test(text)) return '';
  const pad = (month) => String(month).padStart(2, '0');
  const named = /^([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(text);
  if (named) {
    const month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
    if (month) return `${named[2]}-${pad(month)}`;
  }
  const monthFirst = /^(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(text);
  if (monthFirst && Number(monthFirst[1]) >= 1 && Number(monthFirst[1]) <= 12) return `${monthFirst[2]}-${pad(monthFirst[1])}`;
  const yearFirst = /^(\d{4})\s*[/.]\s*(\d{1,2})$/.exec(text);
  if (yearFirst && Number(yearFirst[2]) >= 1 && Number(yearFirst[2]) <= 12) return `${yearFirst[1]}-${pad(yearFirst[2])}`;
  return text;
}

const asText = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const LINK_KEYS = ['portfolio', 'linkedin', 'facebook', 'github'];

/**
 * Bring saved or edited profile sections into one shape: every link key present,
 * every row field a string, and work dates in YYYY or YYYY-MM form. Older
 * profiles can be missing link keys or hold nulls or dates in words, which made
 * every save fail even when the change itself was valid.
 */
export function normalizeProfileSections({ links, experience, education, skills } = {}) {
  const linkSource = links && typeof links === 'object' && !Array.isArray(links) ? links : {};
  return {
    links: Object.fromEntries(LINK_KEYS.map((key) => [key, asText(linkSource[key]).trim()])),
    experience: (Array.isArray(experience) ? experience : [])
      .filter((row) => row && typeof row === 'object' && !Array.isArray(row))
      .map((row) => ({
        ...row,
        title: asText(row.title),
        company: asText(row.company),
        startDate: normalizeWorkDate(asText(row.startDate)),
        endDate: normalizeWorkDate(asText(row.endDate)),
        responsibilities: (Array.isArray(row.responsibilities) ? row.responsibilities : [])
          .map(asText).filter((item) => item.trim()),
      })),
    education: (Array.isArray(education) ? education : [])
      .filter((row) => row && typeof row === 'object' && !Array.isArray(row))
      .map((row) => ({
        ...row,
        degree: asText(row.degree ?? row.degreeLevel ?? row.fieldOfStudy),
        school: asText(row.school),
        year: asText(row.year),
      })),
    skills: (Array.isArray(skills) ? skills : []).map(asText).filter((skill) => skill.trim()),
  };
}

export function validateWorkDate(value, label) {
  if (!String(value ?? '').trim()) return '';
  return workDateParts(value) ? '' : `${label} must be a valid year (YYYY) or year and month (YYYY-MM).`;
}

export function profileValidation(phone, location, links, experiences, education, skills, headline = '', summary = '') {
  const errors = {
    headline: validateOptionalText(headline, 'Headline', 150),
    summary: validateOptionalText(summary, 'Professional summary', 1000),
    phone: validatePhone(phone, false),
    location: validateLocation(location, 'Location', false),
    ...Object.fromEntries(['portfolio', 'linkedin', 'facebook', 'github'].map((key) =>
      [key, validateWebUrl(links[key], `${key[0].toUpperCase()}${key.slice(1)} URL`)])),
  };
  experiences.forEach((job, index) => {
    errors[`experience_${index}_title`] = validateRequiredText(job.title, 'Job title', 150);
    errors[`experience_${index}_company`] = validateRequiredText(job.company, 'Company', 120);
    errors[`experience_${index}_startDate`] = validateWorkDate(job.startDate, 'Start date');
    errors[`experience_${index}_endDate`] = validateWorkDate(job.endDate, 'End date');
    const start = workDateParts(job.startDate);
    const end = workDateParts(job.endDate);
    if (start && end && (end.year < start.year || (end.year === start.year && start.hasMonth && end.hasMonth && end.month < start.month))) {
      errors[`experience_${index}_endDate`] = 'End date must be after the start date.';
    }
    errors[`experience_${index}_responsibilities`] = validateOptionalText((job.responsibilities || []).join('\n'), 'Responsibilities', 3000);
  });
  education.forEach((item, index) => {
    errors[`education_${index}_degree`] = validateRequiredText(item.degree ?? item.degreeLevel ?? item.fieldOfStudy, 'Degree', 150);
    errors[`education_${index}_school`] = validateRequiredText(item.school, 'School', 150);
    const year = String(item.year ?? '').trim();
    const period = /^(\d{4})(?:\s*[-\u2013\u2014]\s*(\d{4}|present|current))?$/i.exec(year);
    const lastYear = new Date().getFullYear() + 1;
    if (year && (!period || Number(period[1]) < 1900 || Number(period[1]) > lastYear ||
      (period[2] && /^\d/.test(period[2]) && (Number(period[2]) < Number(period[1]) || Number(period[2]) > lastYear)))) {
      errors[`education_${index}_year`] = 'Enter a valid year or year range, such as 2020–2024 or 2024–Present.';
    }
  });
  errors.skills = skills.length > 50 ? 'Add no more than 50 skills.'
    : skills.map((skill) => validateRequiredText(skill, 'Each skill', 80)).find(Boolean) || '';
  return errors;
}

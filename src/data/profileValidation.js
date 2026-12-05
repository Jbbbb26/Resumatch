import { validateLocation, validateOptionalText, validatePhone, validateRequiredText, validateWebUrl } from './validation.js';

const workDateParts = (value) => {
  const match = /^(\d{4})(?:-(\d{2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2] || 1);
  if (year < 1900 || year > new Date().getFullYear() + 1 || month < 1 || month > 12) return null;
  return { year, month, hasMonth: Boolean(match[2]) };
};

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

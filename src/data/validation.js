import { jobTextOnly } from './services/jobText.js';
import { EMPLOYMENT_TYPES, SALARY_MAX_ALLOWED, WORK_TYPES } from './jobOptions.js';
import { skillTagError } from './jobSkills.js';
import { accountEmailDomainProblem, allowsFreeRecruiterEmail } from '../../supabase/functions/_shared/emailDomains.js';

// The Supabase project this browser build talks to (undefined when run by Node).
const BROWSER_SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL;

/** True on staging, where recruiters may temporarily use free email services. */
export const freeRecruiterEmailAllowed = () => allowsFreeRecruiterEmail(BROWSER_SUPABASE_URL);

const text = (value) => String(value ?? '').trim();
const hasContent = (value) => /[\p{L}\p{N}]/u.test(text(value));

export function validateRequiredText(value, label, maxLength = 120) {
  const valueText = text(value);
  if (!hasContent(valueText)) return `${label} is required.`;
  if (valueText.length > maxLength) return `${label} must be ${maxLength} characters or fewer.`;
  if (/[<>\x00-\x08\x0b\x0c\x0e-\x1f]/.test(valueText)) return `${label} contains invalid characters.`;
  return '';
}

export function validateOptionalText(value, label, maxLength = 500) {
  return text(value) ? validateRequiredText(value, label, maxLength) : '';
}

/**
 * A name from another service (Google) made to pass validateName: "Dela Cruz, Juan"
 * becomes "Juan Dela Cruz", and characters a name can't contain are dropped.
 */
export function cleanPersonName(value) {
  let name = text(value).replace(/\s+/g, ' ');
  const lastFirst = name.match(/^([^,]+),\s*([^,]+)$/);
  // "Juan Dela Cruz, Jr." keeps its order; only "Last, First" is turned around.
  const suffix = /^(jr|sr|ii|iii|iv|v)\.?$/i;
  if (lastFirst && !suffix.test(lastFirst[2].trim())) name = `${lastFirst[2]} ${lastFirst[1]}`;
  name = name.replace(/[^\p{L}\p{M}\s.'’-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return name.replace(/^[^\p{L}\p{M}]+/u, '').slice(0, 100).trim();
}

export function validateName(value) {
  const error = validateRequiredText(value, 'Full name', 100);
  if (error) return error;
  return /^[\p{L}\p{M}][\p{L}\p{M}\s.'’-]*$/u.test(text(value)) ? '' : 'Full name can contain letters, spaces, apostrophes, periods, and hyphens.';
}

export function validateEmail(value) {
  const email = text(value);
  if (!email) return 'Email is required.';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.';
  return '';
}

/** Email rules for creating an account or signing in: also refuses temporary inboxes. */
/** Email for a new or signed-in account. Recruiters need a work email (FR-AUTH-02). */
export function validateAccountEmail(value, role) {
  return validateEmail(value) || accountEmailDomainProblem(value, role, { supabaseUrl: BROWSER_SUPABASE_URL });
}

export function validatePhone(value, required = true) {
  const phone = text(value);
  if (!phone) return required ? 'Phone number is required.' : '';
  const digits = phone.replace(/\D/g, '');
  if (!/^\+?[0-9][0-9\s().-]*$/.test(phone) || digits.length < 7 || digits.length > 15 || phone.length > 25) {
    return 'Enter a phone number with 7–15 digits (spaces, dashes, and + are allowed).';
  }
  return '';
}

export function validateAddress(value, label = 'Address', required = true) {
  if (!text(value)) return required ? `${label} is required.` : '';
  const error = validateRequiredText(value, label, 180);
  if (error) return error;
  const address = text(value);
  if (!/^[\p{L}\p{M}\p{N}\s,.'#()/-]+$/u.test(address)) return `${label} contains invalid characters.`;
  if (address.length < 8 || address.split(/[\s,]+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length < 2
    || !/[\p{L}]/u.test(address) || /(.)\1{5,}/u.test(address)) {
    return `Enter a complete ${label.toLowerCase()} with a street or area and city.`;
  }
  return '';
}

export function validateLocation(value, label = 'Location', required = true) {
  if (!text(value)) return required ? `${label} is required.` : '';
  const error = validateRequiredText(value, label, 120);
  if (error) return error;
  const location = text(value);
  return location.length >= 3 && /[\p{L}]{3,}/u.test(location)
    && /^[\p{L}\p{M}\p{N}\s,.'#()/-]+$/u.test(location) && !/(.)\1{5,}/u.test(location)
    ? '' : `Enter a valid ${label.toLowerCase()} (city or area).`;
}

export function validateWebUrl(value, label = 'URL', required = false) {
  const raw = text(value);
  if (!raw) return required ? `${label} is required.` : '';
  if (raw.length > 2048 || !/^https?:\/\//i.test(raw)) return `Enter a valid ${label.toLowerCase()} starting with https:// or http://.`;
  try {
    const url = new URL(raw);
    const domain = url.hostname;
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)) {
      return `Enter a valid ${label.toLowerCase()} with a domain name.`;
    }
  } catch {
    return `Enter a valid ${label.toLowerCase()} with a domain name.`;
  }
  return '';
}

export function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 8) return 'Use at least 8 characters.';
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) {
    return 'Include an uppercase letter, a lowercase letter, and a number.';
  }
  if (value.length > 72) return 'Use 72 characters or fewer.';
  return '';
}

export function validateSalary(value, label = 'Salary', max = SALARY_MAX_ALLOWED) {
  const raw = text(value);
  if (!raw) return '';
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)) return `${label} must be a non-negative whole number.`;
  if (Number(raw.replaceAll(',', '')) > max) return `${label} must be ${max.toLocaleString()} or less.`;
  return '';
}

export function validateJobFields(job) {
  const errors = {
    title: validateRequiredText(job.title, 'Job title', 150),
    location: validateLocation(job.location, 'Location', job.work_type !== 'Remote'),
    work_type: WORK_TYPES.includes(job.work_type) ? '' : 'Choose a valid work type.',
    employment_type: EMPLOYMENT_TYPES.includes(job.employment_type) ? '' : 'Choose a valid employment type.',
    description: validateRequiredText(jobTextOnly(job.description), 'Description', 5000),
    requirements: validateRequiredText(jobTextOnly(job.requirements), 'Requirements', 3000),
    skills: skillTagError(job),
    salary_min: validateSalary(job.salary_min, 'Minimum salary'),
    salary_max: validateSalary(job.salary_max, 'Maximum salary'),
  };
  const min = Number(String(job.salary_min ?? '').replaceAll(',', ''));
  const max = Number(String(job.salary_max ?? '').replaceAll(',', ''));
  if (!errors.salary_min && !errors.salary_max && text(job.salary_min) && text(job.salary_max) && max < min) {
    errors.salary_max = 'Maximum salary must be at least the minimum salary.';
  }
  return errors;
}

export function validateExperience(value) {
  const raw = text(value);
  if (!raw) return '';
  const number = Number(raw);
  return /^\d+(?:\.\d{1,2})?$/.test(raw) && number <= 80 ? '' : 'Years of experience must be between 0 and 80.';
}

export function validateYear(value, label = 'Year', required = false) {
  const raw = text(value);
  if (!raw) return required ? `${label} is required.` : '';
  const year = Number(raw);
  return /^\d{4}$/.test(raw) && year >= 1900 && year <= new Date().getFullYear() + 1 ? '' : `Enter a valid ${label.toLowerCase()} (YYYY).`;
}

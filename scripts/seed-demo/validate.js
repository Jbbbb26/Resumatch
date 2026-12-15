// Offline checks: every demo record must pass the same rules the app and
// database enforce, so seeding never fails half-way on presentation day.
import { validateJobFields, validateName, validatePhone, validateLocation } from '../../src/data/validation.js';
import { profileValidation } from '../../src/data/profileValidation.js';
import { buildApplicationSnapshot, getMissingInformation } from '../../src/data/applicationSnapshot.js';
import { EXPERIENCE_LEVELS, JOB_CATEGORIES } from '../../src/data/jobOptions.js';
import { resolveLocation } from '../../src/data/phLocations.js';
import { APPLICANTS, APPLICATIONS, COMPANIES, JOBS, MESSAGES, SAVED_JOBS, STAGE_PATHS } from './data.js';

const REJECTION_REASONS = ['qualifications', 'experience', 'position_filled', 'application_incomplete', 'other'];
const CLOSED = ['hired', 'rejected', 'withdrawn'];

export function validateSeedData() {
  const problems = [];
  const fail = (where, message) => message && problems.push(`${where}: ${message}`);
  const companies = new Map(COMPANIES.map((company) => [company.key, company]));
  const jobs = new Map(JOBS.map((job) => [job.key, job]));
  const people = new Map(APPLICANTS.map((person) => [person.key, person]));

  const keys = [...COMPANIES.flatMap((c) => [c.key, c.recruiter.key]), ...JOBS.map((j) => j.key), ...APPLICANTS.map((a) => a.key)];
  const accountKeys = [...COMPANIES.map((c) => c.key), ...APPLICANTS.map((a) => a.key)];
  if (new Set(accountKeys).size !== accountKeys.length) fail('keys', 'account keys must be unique');
  if (new Set(JOBS.map((j) => j.key)).size !== JOBS.length) fail('keys', 'job keys must be unique');
  if (keys.some((key) => !/^[a-z]+$/.test(key))) fail('keys', 'use lowercase letters only (they become e-mail addresses)');

  for (const company of COMPANIES) {
    fail(`company ${company.key}`, validateName(company.recruiter.fullName));
    fail(`company ${company.key}`, validateLocation(company.details.location));
    if (!company.details.companyName || company.details.companyName.length > 120) fail(`company ${company.key}`, 'company name 1–120 characters');
    if ((company.details.description || '').length > 2000) fail(`company ${company.key}`, 'description over 2000 characters');
  }

  for (const job of JOBS) {
    const where = `job ${job.key}`;
    if (!companies.has(job.company)) fail(where, `unknown company ${job.company}`);
    Object.values(validateJobFields(job)).filter(Boolean).forEach((message) => fail(where, message));
    if (!EXPERIENCE_LEVELS.includes(job.experience_level)) fail(where, 'invalid experience level');
    if (!JOB_CATEGORIES.includes(job.job_category)) fail(where, 'invalid job category');
    if (job.state && !['closed', 'archived'].includes(job.state)) fail(where, 'state must be closed or archived');
  }

  for (const person of APPLICANTS) {
    const where = `applicant ${person.key}`;
    fail(where, validateName(person.fullName));
    fail(where, validatePhone(person.phone));
    Object.values(profileValidation(person.phone, person.location, person.links, person.experience,
      person.education, person.skills, person.headline, person.summary)).filter(Boolean).forEach((message) => fail(where, message));
    if (!resolveLocation(person.location)) fail(where, `heatmap cannot place "${person.location}"`);
    const [firstName, ...rest] = person.fullName.split(' ');
    const profile = {
      firstName, lastName: rest.join(' '), email: `${person.key}@resumatch-demo.test`, phone: person.phone, location: person.location,
      resume_data: { headline: person.headline, summary: person.summary, skills: person.skills, experience: person.experience, education: person.education, links: person.links },
    };
    const missing = getMissingInformation(buildApplicationSnapshot(profile, { email: profile.email }, { name: 'versions/x/y.pdf' }));
    if (missing.length) fail(where, `cannot apply, missing ${missing.join(', ')}`);
  }

  const pairs = new Set();
  for (const plan of APPLICATIONS) {
    const where = `application ${plan.applicant} → ${plan.job}`;
    const job = jobs.get(plan.job);
    if (!people.has(plan.applicant)) fail(where, 'unknown applicant');
    if (!job) { fail(where, 'unknown job'); continue; }
    if (job.state === 'archived') fail(where, 'cannot apply to an archived listing');
    if (pairs.has(`${plan.applicant}:${plan.job}`)) fail(where, 'duplicate application');
    pairs.add(`${plan.applicant}:${plan.job}`);
    if (!(plan.stage in STAGE_PATHS)) fail(where, `unknown stage ${plan.stage}`);
    if (!(plan.applied >= 0 && plan.applied < job.created)) fail(where, 'must be applied after the job was posted');
    if (plan.stage === 'rejected' && !REJECTION_REASONS.includes(plan.reason)) fail(where, 'needs a standard rejection reason');
    if ((plan.feedback || '').length > 1000) fail(where, 'feedback over 1000 characters');
    if (plan.stage === 'interview') {
      const { inDays, mode, location, notes = '' } = plan.interview || {};
      if (!(inDays > 0)) fail(where, 'interview must be in the future');
      if (!['Video call', 'In person', 'Phone call'].includes(mode)) fail(where, 'invalid interview mode');
      if (mode === 'Video call' && !/^https?:\/\/[^\s/]+/i.test(location || '')) fail(where, 'video call needs a meeting link');
      if (mode === 'In person' && !String(location || '').trim()) fail(where, 'in-person interview needs an address');
      if (mode === 'Phone call' && location && (!/^\+?[0-9() .-]+$/.test(location) || !/^\d{7,15}$/.test(location.replace(/\D/g, '')))) fail(where, 'phone needs 7–15 digits');
      if (notes.length > 1000 || String(location).length > 300) fail(where, 'interview details too long');
    }
  }

  const stageOf = new Map(APPLICATIONS.map((plan) => [`${plan.applicant}:${plan.job}`, plan.stage]));
  for (const conversation of MESSAGES) {
    const where = `messages ${conversation.applicant} → ${conversation.job}`;
    const stage = stageOf.get(`${conversation.applicant}:${conversation.job}`);
    if (!stage) fail(where, 'no matching application');
    else if (CLOSED.includes(stage)) fail(where, 'messaging is read-only for closed applications');
    for (const [from, body] of conversation.thread) {
      if (!['recruiter', 'applicant'].includes(from)) fail(where, `unknown sender ${from}`);
      if (!body.trim() || body.length > 2000) fail(where, 'message must be 1–2000 characters');
    }
  }

  for (const saved of SAVED_JOBS) {
    if (!people.has(saved.applicant) || !jobs.has(saved.job)) fail(`saved ${saved.applicant} → ${saved.job}`, 'unknown applicant or job');
  }
  return problems;
}

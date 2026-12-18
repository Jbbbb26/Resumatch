// Profile completeness: which required parts of a candidate profile are filled in.
// Every item counts equally. Name and email are required at sign-up, so they are
// always present and not listed.
import { filterResumeSkills } from './skillFilters.js';

/** `section` is the part of the profile form an item is fixed in. */
export const PROFILE_REQUIREMENTS = [
  { id: 'phone', label: 'Phone number', section: 'phone' },
  { id: 'location', label: 'Location', section: 'location' },
  { id: 'resume', label: 'PDF resume', section: 'resume' },
  { id: 'experience', label: 'Work experience', section: 'experience' },
  { id: 'education', label: 'Education', section: 'education' },
  { id: 'skills', label: 'Skills', section: 'skills' },
];

const hasText = (value) => Boolean(String(value ?? '').trim());
const list = (value) => (Array.isArray(value) ? value : []);

/** @returns {{ percent: number, missing: { id: string, label: string, section: string }[] }} */
export function profileCompletion({ phone, location, hasResume, experience, education, skills } = {}) {
  const done = {
    phone: hasText(phone),
    location: hasText(location),
    resume: Boolean(hasResume),
    experience: list(experience).some((job) => hasText(job?.title) && hasText(job?.company)),
    education: list(education).some((item) =>
      hasText(item?.school) && hasText(item?.degree ?? item?.degreeLevel ?? item?.fieldOfStudy)),
    skills: filterResumeSkills(list(skills)).length > 0,
  };
  const missing = PROFILE_REQUIREMENTS.filter((item) => !done[item.id]);
  const filled = PROFILE_REQUIREMENTS.length - missing.length;
  return { percent: Math.round((filled / PROFILE_REQUIREMENTS.length) * 100), missing };
}

/** Same calculation for a saved candidate_profiles row. */
export function profileRowCompletion(row) {
  const data = row?.resume_data || {};
  return profileCompletion({
    phone: row?.phone,
    location: row?.location,
    // Profiles saved before versioned uploads have no activeFile entry.
    hasResume: Object.hasOwn(data, 'activeFile') ? data.activeFile?.name : (row?.resumeFileUrl || row?.last_synced),
    experience: data.experience,
    education: data.education,
    skills: data.skills,
  });
}

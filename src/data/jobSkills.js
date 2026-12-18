import { skillKey } from './skillAliases.js';

export function normalizeSkillTags(value) {
  if (!Array.isArray(value)) return null;
  const tags = value.map((item) => typeof item === 'string' ? item.trim() : null);
  if (tags.some((tag) => tag === null || tag.length > 80) || tags.length > 30) return null;
  const unique = new Map();
  for (const tag of tags.filter(Boolean)) {
    const key = tag.toLocaleLowerCase();
    if (!unique.has(key)) unique.set(key, tag);
  }
  return [...unique.values()];
}

export function skillTagError(job) {
  const required = normalizeSkillTags(job.required_skills ?? []);
  const preferred = normalizeSkillTags(job.preferred_skills ?? []);
  if (!required || !preferred) return 'Use no more than 30 skill tags, each 80 characters or fewer.';
  const requiredNames = new Set(required.map((tag) => tag.toLocaleLowerCase()));
  if (preferred.some((tag) => requiredNames.has(tag.toLocaleLowerCase()))) {
    return 'A skill cannot be both required and preferred.';
  }
  return '';
}

export function compareSkillTags(job, candidateSkills) {
  const skills = new Map();
  for (const item of Array.isArray(candidateSkills) ? candidateSkills : []) {
    const name = (typeof item === 'string' ? item : item?.name || '').trim();
    if (name) skills.set(skillKey(name), name);
  }
  const required = normalizeSkillTags(job.required_skills ?? []) || [];
  const preferred = normalizeSkillTags(job.preferred_skills ?? []) || [];
  const tagged = [...required, ...preferred];
  return {
    matched: tagged.filter((tag) => skills.has(skillKey(tag))),
    missing: required.filter((tag) => !skills.has(skillKey(tag))),
    preferredMissing: preferred.filter((tag) => !skills.has(skillKey(tag))),
    extra: [...skills].filter(([key]) => !tagged.some((listed) => skillKey(listed) === key)).map(([, name]) => name),
  };
}

/** Use the saved requirement rows, not today's job tags, for application reviews. */
export function compareAnalysisSkillTags(analysis, candidateSkills) {
  const rows = Array.isArray(analysis?.requirements) ? analysis.requirements : [];
  const requiredRows = rows.filter((row) => row.source === 'required_skill');
  const preferredRows = rows.filter((row) => row.source === 'preferred_skill');
  const required_skills = requiredRows.map((row) => row.text);
  const preferred_skills = preferredRows.map((row) => row.text);
  if (!required_skills.length && !preferred_skills.length) return null;
  const listed = compareSkillTags({ required_skills, preferred_skills }, candidateSkills);
  return {
    matched: [...requiredRows, ...preferredRows].filter((row) => row.status === 'met').map((row) => row.text),
    partial: [...requiredRows, ...preferredRows].filter((row) => row.status === 'partial').map((row) => row.text),
    missing: requiredRows.filter((row) => !['met', 'partial'].includes(row.status)).map((row) => row.text),
    preferredMissing: preferredRows.filter((row) => !['met', 'partial'].includes(row.status)).map((row) => row.text),
    extra: listed.extra,
  };
}

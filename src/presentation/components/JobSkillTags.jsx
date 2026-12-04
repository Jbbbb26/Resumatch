import React from 'react';

export function JobSkillTags({ job, isDarkMode }) {
  const groups = [
    ['Required skills', job?.required_skills],
    ['Preferred skills', job?.preferred_skills],
  ].filter(([, tags]) => Array.isArray(tags) && tags.length);
  if (!groups.length) return null;
  return <section className="space-y-3" aria-label="Job skill tags">
    {groups.map(([label, tags]) => <div key={label}>
      <h3 className={`mb-1.5 text-sm font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>{label}</h3>
      <div className="flex flex-wrap gap-2">{tags.map((tag) => <span key={tag} className={`rounded-full px-2.5 py-1 text-xs ${isDarkMode ? 'bg-white/10 text-slate-200' : 'bg-slate-100 text-slate-700'}`}>{tag}</span>)}</div>
    </div>)}
  </section>;
}

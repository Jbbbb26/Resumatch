// Spoken languages belong outside the Skills list. Match whole names so
// technical skills such as Java and Python remain untouched.
const SPOKEN_LANGUAGES = new Set([
  'arabic', 'bisaya', 'cantonese', 'cebuano', 'chinese', 'english',
  'filipino', 'french', 'german', 'hindi', 'ilocano', 'indonesian',
  'italian', 'japanese', 'korean', 'malay', 'mandarin', 'portuguese',
  'russian', 'spanish', 'tagalog', 'thai', 'vietnamese',
]);

export const filterResumeSkills = (skills) => (Array.isArray(skills) ? skills : [])
  .filter((skill) => typeof skill === 'string')
  .map((skill) => skill.trim())
  .filter((skill) => skill && !SPOKEN_LANGUAGES.has(skill.toLowerCase().replace(/\s+language$/, '')));

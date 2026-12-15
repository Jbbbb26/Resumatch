// Names for the same skill, and skills that show another one. Used by the match
// score and the skill tag groups. Add new entries here.

/** Each line is one skill, written the ways it appears on resumes and job posts. */
const SAME_SKILL = [
  ['JavaScript', 'JS', 'ECMAScript'],
  ['TypeScript', 'TS'],
  ['Node.js', 'Node'],
  ['React', 'React.js'],
  ['Vue', 'Vue.js'],
  ['Next.js', 'NextJS'],
  ['Express', 'Express.js'],
  ['PostgreSQL', 'Postgres'],
  ['SQL Server', 'MSSQL', 'MS SQL'],
  ['MongoDB', 'Mongo'],
  ['Kubernetes', 'K8s'],
  ['Amazon Web Services', 'AWS'],
  ['Google Cloud Platform', 'Google Cloud', 'GCP'],
  ['C#', 'C Sharp', 'CSharp'],
  ['C++', 'CPP'],
  ['Go', 'Golang'],
  ['HTML', 'HTML5'],
  ['CSS', 'CSS3'],
  ['CI/CD', 'Continuous Integration'],
  ['Artificial Intelligence', 'AI'],
  ['Machine Learning', 'ML'],
  ['Natural Language Processing', 'NLP'],
  ['Quality Assurance', 'QA'],
  ['User Interface Design', 'UI Design'],
  ['User Experience Design', 'UX Design'],
  ['Search Engine Optimization', 'SEO'],
  ['Customer Relationship Management', 'CRM'],
  ['Human Resources', 'HR'],
  ['Microsoft Office', 'MS Office'],
  ['Microsoft Excel', 'MS Excel', 'Excel'],
  ['Microsoft Word', 'MS Word'],
  ['Microsoft PowerPoint', 'MS PowerPoint', 'PowerPoint'],
];

/** Having the skill on the left shows some knowledge of those on the right, not the reverse. */
const SHOWS = {
  React: ['JavaScript'], Vue: ['JavaScript'], Angular: ['JavaScript', 'TypeScript'], jQuery: ['JavaScript'],
  'Node.js': ['JavaScript'], TypeScript: ['JavaScript'],
  'Next.js': ['React', 'JavaScript'], 'React Native': ['React', 'JavaScript'], Express: ['Node.js', 'JavaScript'],
  Django: ['Python'], Flask: ['Python'], FastAPI: ['Python'], Pandas: ['Python'],
  Laravel: ['PHP'], CodeIgniter: ['PHP'], 'Spring Boot': ['Java'], 'Ruby on Rails': ['Ruby'], 'ASP.NET': ['C#'],
  MySQL: ['SQL'], PostgreSQL: ['SQL'], 'SQL Server': ['SQL'], SQLite: ['SQL'], MariaDB: ['SQL'],
  Bootstrap: ['CSS'], 'Tailwind CSS': ['CSS'],
};

const keyOf = (name) => String(name ?? '').normalize('NFKC').toLowerCase().replace(/[\s.\-/_]+/g, '');
const groups = new Map(SAME_SKILL.flatMap((names) => names.map((name) => [keyOf(name), names])));

/** The same key for every way of writing one skill, e.g. "JS" and "JavaScript". */
export const skillKey = (name) => keyOf(groups.get(keyOf(name))?.[0] ?? name);

/** Other ways to write this skill. */
export const otherSkillNames = (name) => (groups.get(keyOf(name)) || []).filter((other) => keyOf(other) !== keyOf(name));

/** Skills that show some knowledge of this one. */
export const skillsShowing = (name) => Object.entries(SHOWS)
  .filter(([, shown]) => shown.some((item) => skillKey(item) === skillKey(name)))
  .map(([skill]) => skill);

import assert from 'node:assert/strict';
import test from 'node:test';
import { filterResumeSkills } from '../src/data/skillFilters.js';
import { interpretReply } from '../resumeParser.js';

test('removes spoken languages without removing technical skills', () => {
  assert.deepEqual(
    filterResumeSkills([' English ', 'FILIPINO', 'Tagalog language', 'Java', 'Python', 'English writing']),
    ['Java', 'Python', 'English writing'],
  );
});

test('resume parsing saves skills without spoken languages', () => {
  const resume = interpretReply(JSON.stringify({
    experience: [], education: [], skills: ['C#', 'English', 'Filipino', 'MySQL'],
  }));
  assert.deepEqual(resume.skills, ['C#', 'MySQL']);
});

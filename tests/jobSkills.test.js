import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAnalysisSkillTags, compareSkillTags, normalizeSkillTags, skillTagError } from '../src/data/jobSkills.js';
import { jobItems, jobEmbeddingText } from '../matchAnalysis.js';
import { refreshJobMatches } from '../refreshJobMatches.js';

test('required and preferred skill tags are checked and included in matching', () => {
  const job = { title: 'Engineer', requirements: 'Build reliable web applications.',
    description: 'Maintain production systems.', required_skills: ['React', 'SQL'], preferred_skills: ['Docker'] };
  assert.deepEqual(normalizeSkillTags(['React', ' react ', 'SQL']), ['React', 'SQL']);
  assert.equal(skillTagError(job), '');
  assert.match(jobEmbeddingText(job), /required skills: react, sql/);
  assert.ok(jobItems(job).some((item) => item.text === 'SQL' && item.weight === 1));
  assert.ok(jobItems(job).some((item) => item.text === 'Docker' && item.weight === 0.5));
  assert.deepEqual(compareSkillTags(job, ['React', 'TypeScript']), {
    matched: ['React'], missing: ['SQL'], preferredMissing: ['Docker'], extra: ['TypeScript'],
  });
  assert.match(skillTagError({ ...job, preferred_skills: ['React'] }), /both required and preferred/);
});

test('application skill groups use saved requirement tags and submitted skills', () => {
  const analysis = { requirements: [
    { text: 'Zendesk', source: 'required_skill', status: 'met' },
    { text: 'SQL', source: 'required_skill', status: 'missing' },
    { text: 'Docker', source: 'preferred_skill', status: 'missing' },
  ] };
  const savedSkills = ['Zendesk', 'Live Chat'];
  assert.deepEqual(compareAnalysisSkillTags(analysis, savedSkills), {
    matched: ['Zendesk'], missing: ['SQL'], preferredMissing: ['Docker'], extra: ['Live Chat'],
  });
  assert.equal(compareAnalysisSkillTags({ requirements: [{ text: 'SQL', source: 'requirement' }] }, savedSkills), null);
  assert.deepEqual(compareAnalysisSkillTags({ requirements: [
    { text: 'Zendesk', source: 'required_skill', status: 'met' },
  ] }, ['Live Chat']), {
    matched: ['Zendesk'], missing: [], preferredMissing: [], extra: ['Live Chat'],
  });
});

test('editing a job refreshes cached and applicant analyses once per candidate', async () => {
  const seen = [];
  const supabase = { from(table) { return { select() { return { eq() { return { range: async () => ({
    data: table === 'job_match_analysis' ? [{ candidate_id: 'a' }, { candidate_id: 'b' }]
      : [{ candidate_id: 'b' }, { candidate_id: 'c' }], error: null,
  }) }; } }; } }; } };
  const result = await refreshJobMatches({ supabase, ai: {}, jobId: 'job-1', analyze: async ({ candidateId, jobIds }) => {
    seen.push(candidateId);
    assert.deepEqual(jobIds, ['job-1']);
  } });
  assert.deepEqual(seen.sort(), ['a', 'b', 'c']);
  assert.deepEqual(result, { total: 3, failed: 0 });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createUpdateResumeDataHandler } from '../resumeData.js';

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const body = {
  experience: [{ title: 'New role', company: 'New company', startDate: '2025', endDate: '', responsibilities: ['New duty'] }],
  education: [{ degree: 'Computer Science', school: 'Example University', year: '2024' }],
  skills: ['React'],
  links: { portfolio: '', linkedin: '', facebook: '', github: '' },
  phone: '', location: '', headline: 'Frontend engineer', summary: 'I build accessible React applications.',
};

test('manual resume edit refreshes matching fields and embedding while retaining the active PDF', async () => {
  const activeFile = { name: 'versions/candidate-1/resume.pdf' };
  let saved;
  let embeddingText;
  const supabase = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {
      resume_data: { activeFile, originalFileName: 'resume.pdf', experience: body.experience,
        education: body.education, skills: body.skills },
      resume_embedding: [0, 1],
    }, error: null }) }) }),
    update: (payload) => { saved = payload; return {
      eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'candidate-1' }, error: null }) }) }),
    }; },
  }) };
  const ai = { models: { embedContent: async ({ contents }) => {
    embeddingText = contents;
    return { embeddings: [{ values: [1, 0] }] };
  } } };
  const res = response();
  await createUpdateResumeDataHandler({ supabase, ai })({
    user: { id: 'candidate-1', user_metadata: { role: 'job_seeker' } }, body,
  }, res);
  assert.equal(res.body.success, true);
  assert.deepEqual(saved.experience, body.experience);
  assert.deepEqual(saved.education, body.education);
  assert.deepEqual(saved.resume_embedding, [1, 0]);
  assert.deepEqual(saved.resume_data.activeFile, activeFile);
  assert.equal(saved.resume_data.originalFileName, 'resume.pdf');
  assert.equal(saved.resume_data.headline, body.headline);
  assert.equal(saved.resume_data.summary, body.summary);
  assert.match(embeddingText, /new duty/);
  assert.match(embeddingText, /accessible react/);
  assert.match(embeddingText, /computer science/);
});

test('invalid edits and embedding failures leave the saved profile untouched', async () => {
  let writes = 0;
  const supabase = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { resume_data: {} }, error: null }) }) }),
    update: () => { writes += 1; },
  }) };
  const ai = { models: { embedContent: async () => { throw new Error('Unavailable'); } } };
  const handler = createUpdateResumeDataHandler({ supabase, ai });
  const invalid = response();
  await handler({ user: { id: 'candidate-1', user_metadata: { role: 'job_seeker' } }, body: { ...body, skills: [42] } }, invalid);
  assert.equal(invalid.statusCode, 422);
  const failed = response();
  await handler({ user: { id: 'candidate-1', user_metadata: { role: 'job_seeker' } }, body }, failed);
  assert.equal(failed.statusCode, 500);
  assert.equal(writes, 0);
});

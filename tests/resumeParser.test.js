import assert from 'node:assert/strict';
import test from 'node:test';
import { createParseResumeHandler, generateResumeContent, interpretReply, mergeResumeContact } from '../resumeParser.js';

test('uses the fallback model when the primary resume model is overloaded', async () => {
  const calls = [];
  const contents = [{ inlineData: { data: 'pdf-data', mimeType: 'application/pdf' } }];
  const ai = { models: { generateContent: async (request) => {
    calls.push(request);
    if (request.model === 'gemini-3.6-flash') throw Object.assign(new Error('high demand'), { status: 503 });
    return { text: '{"skills":["JavaScript"]}' };
  } } };

  const result = await generateResumeContent(ai, contents);

  assert.equal(result.text, '{"skills":["JavaScript"]}');
  assert.deepEqual(calls.map(({ model }) => model), ['gemini-3.6-flash', 'gemini-3.5-flash-lite']);
  assert.ok(calls.every((call) => call.contents === contents));
});

test('does not switch models for a PDF validation error', async () => {
  const calls = [];
  const error = Object.assign(new Error('Invalid PDF document'), { status: 400 });
  const ai = { models: { generateContent: async ({ model }) => {
    calls.push(model);
    throw error;
  } } };

  await assert.rejects(generateResumeContent(ai, []), (caught) => caught === error);
  assert.deepEqual(calls, ['gemini-3.6-flash']);
});

test('resume contact extraction accepts valid contact and ignores invented or malformed values', () => {
  const base = { experience: [{ title: 'Engineer', company: 'Acme' }], education: [], skills: ['JavaScript'] };
  const valid = interpretReply(JSON.stringify({ ...base, phone: '+63 917 123 4567', location: 'Manila, Metro Manila' }));
  assert.equal(valid.phone, '+63 917 123 4567');
  assert.equal(valid.location, 'Manila, Metro Manila');
  const invalid = interpretReply(JSON.stringify({ ...base, phone: 'call me', location: '@@@' }));
  assert.equal(invalid.phone, '');
  assert.equal(invalid.location, '');
  assert.deepEqual(mergeResumeContact({ phone: '09171234567', location: '' }, valid),
    { phone: '09171234567', location: 'Manila, Metro Manila' });
});

test('resume parsing fills only missing saved contact fields', async () => {
  let updatePayload;
  let embeddingInput;
  const existing = { phone: '09171234567', location: '', resume_data: { links: { github: 'https://github.com/example' } } };
  const supabase = {
    storage: { from: () => ({ download: async () => ({ data: new Blob(['%PDF-1.4\nresume']) }) }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existing, error: null }) }) }),
      update: (payload) => { updatePayload = payload; return { eq: async () => ({ error: null }) }; },
    }),
  };
  const ai = { models: {
    generateContent: async () => ({ text: JSON.stringify({ experience: [{ title: 'Engineer' }], education: [], skills: ['JavaScript'], phone: '+63 999 000 0000', location: 'Manila' }) }),
    embedContent: async ({ contents }) => { embeddingInput = contents; return { embeddings: [{ values: [0.1, 0.2] }] }; },
  } };
  const response = { json(value) { this.body = value; return this; }, status(code) { this.code = code; return this; } };
  await createParseResumeHandler({ supabase, ai })(
    { user: { id: 'candidate-1' }, body: { userId: 'candidate-1', fileName: 'candidate-1-resume.pdf' } }, response);
  assert.equal(response.body.success, true);
  assert.equal(updatePayload.phone, undefined);
  assert.equal(updatePayload.location, 'Manila');
  assert.equal(response.body.data.phone, '09171234567');
  assert.equal(response.body.data.location, 'Manila');
  assert.equal(updatePayload.resume_data.links.github, 'https://github.com/example');
  assert.equal(embeddingInput, embeddingInput.toLowerCase());
});

test('replacement validates bytes before storage and activates only a successfully parsed version', async () => {
  const calls = [];
  const existing = { resume_data: { activeFile: { name: 'versions/candidate-1/previous.pdf' } } };
  const supabase = {
    storage: { from: () => ({
      upload: async (path, _, options) => { calls.push({ path, options }); return { error: null }; },
    }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existing }) }) }),
      update: (payload) => {
        calls.push(payload);
        return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: 'candidate-1' } }) }) }) };
      },
    }),
  };
  const ai = { models: {
    generateContent: async () => ({ text: '{"skills":["JavaScript"]}' }),
    embedContent: async () => ({ embeddings: [{ values: [0.1] }] }),
  } };
  const parse = createParseResumeHandler({ supabase, ai });
  const request = { method: 'PUT', user: { id: 'candidate-1' }, headers: { 'x-resume-filename': 'Resume.pdf' } };
  const response = { json(value) { this.body = value; return this; }, status(code) { this.code = code; return this; } };
  await parse({ ...request, body: Buffer.from('text pretending to be a PDF') }, response);
  assert.equal(response.body.code, 'NOT_PDF');
  assert.equal(calls.length, 0);

  await parse({ ...request, body: Buffer.from('%PDF-1.4\n/Encrypt') }, response);
  assert.equal(response.body.code, 'PASSWORD_PROTECTED');
  assert.equal(calls.length, 0);

  await parse({ ...request, body: Buffer.from('%PDF-1.4\nresume') }, response);
  assert.equal(response.body.success, true);
  assert.match(calls[0].path, /^versions\/candidate-1\/[a-f0-9-]+\.pdf$/);
  assert.equal(calls[0].options.upsert, false);
  assert.equal(calls[1].resume_data.activeFile.name, calls[0].path);
  assert.notEqual(calls[1].resume_data.activeFile.name, existing.resume_data.activeFile.name);
});

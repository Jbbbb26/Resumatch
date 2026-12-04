import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApplicationSnapshot } from '../src/data/applicationSnapshot.js';
import { createSubmitApplicationHandler } from '../submitApplication.js';

const candidateId = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222';
const resumePath = `versions/${candidateId}/resume.pdf`;
const user = { id: candidateId, email: 'candidate@example.com' };
const profile = {
  firstName: 'Test', lastName: 'Candidate', phone: '09171234567', location: 'Quezon City',
  skills: ['Customer support'],
  resume_data: {
    activeFile: { name: resumePath },
    education: [{ degree: 'BS Business', school: 'Example University', year: '2024' }],
    experience: [{ title: 'Support Specialist', company: 'Example Co' }],
  },
};
const snapshot = buildApplicationSnapshot(profile, user, { name: resumePath });

test('application snapshot keeps all saved skills, work history, and profile details', () => {
  const skills = Array.from({ length: 23 }, (_, index) => `Skill ${index + 1}`);
  const details = buildApplicationSnapshot({
    ...profile,
    resume_data: { ...profile.resume_data, headline: 'Support lead',
      links: { linkedin: 'https://example.com/candidate' }, skills },
  }, user, { name: resumePath });
  assert.deepEqual(details.skills, skills);
  assert.equal(details.headline, 'Support lead');
  assert.equal(details.links.linkedin, 'https://example.com/candidate');
  assert.deepEqual(details.experience, profile.resume_data.experience);
});

function response() {
  return {
    code: 200,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('reviewed Quick Apply requires consent and rejects changed profile details', async () => {
  const supabase = {
    from(table) {
      assert.equal(table, 'candidate_profiles');
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) };
    },
    storage: { from: () => ({}) },
  };
  const handler = createSubmitApplicationHandler({ supabase });
  const noConsent = response();
  await handler({ body: { jobId, applicantDetails: snapshot, consent: false }, user }, noConsent);
  assert.equal(noConsent.code, 400);

  const changed = response();
  await handler({ body: { jobId, applicantDetails: { ...snapshot, phone: '09179999999' }, consent: true }, user }, changed);
  assert.equal(changed.code, 409);
  assert.match(changed.body.message, /profile changed/i);
});

test('reviewed Quick Apply calculates its own score and submits the immutable resume path', async () => {
  let submitted;
  const supabase = {
    from(table) {
      if (table === 'candidate_profiles') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) };
      }
      if (table === 'job_postings') {
        const query = { eq: () => query, maybeSingle: async () => ({ data: { id: jobId } }) };
        return { select: () => query };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    storage: { from: () => ({}) },
    async rpc(name, args) { submitted = { name, args }; return { data: { id: 'application-1' } }; },
  };
  const breakdown = {
    score: 82, coverage: 0.8, overallSimilarity: 0.67,
    requirements: [{ text: 'Customer support', status: 'met', credit: 1 }],
    computedAt: '2026-12-04T10:00:00.000Z',
  };
  const handler = createSubmitApplicationHandler({ supabase, analyze: async () => ({ [jobId]: breakdown }) });
  const res = response();
  await handler({ body: { jobId, applicantDetails: snapshot, consent: true, reviewedAnalysis: breakdown }, user }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.success, true);
  assert.equal(submitted.name, 'submit_reviewed_application');
  assert.equal(submitted.args.p_match_score, 82);
  assert.equal(submitted.args.p_applicant_details.resumeFilePath, resumePath);
  assert.equal(submitted.args.p_applicant_details.shareConsent, true);
  assert.deepEqual(submitted.args.p_applicant_details.matchAnalysis, breakdown);
});

test('reviewed Quick Apply rejects a changed analysis before writing an application', async () => {
  let submitted = false;
  const supabase = {
    from(table) {
      if (table === 'candidate_profiles') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) };
      }
      if (table === 'job_postings') {
        const query = { eq: () => query, maybeSingle: async () => ({ data: { id: jobId } }) };
        return { select: () => query };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    storage: { from: () => ({}) },
    async rpc() { submitted = true; return { data: {} }; },
  };
  const handler = createSubmitApplicationHandler({ supabase, analyze: async () => ({
    [jobId]: { score: 10, requirements: [{ text: 'Zendesk', status: 'missing' }] },
  }) });
  const res = response();
  await handler({ body: { jobId, applicantDetails: snapshot, consent: true,
    reviewedAnalysis: { score: 96, requirements: [{ text: 'Zendesk', status: 'met' }] } }, user }, res);
  assert.equal(res.code, 409);
  assert.match(res.body.message, /match analysis changed/i);
  assert.equal(submitted, false);
});

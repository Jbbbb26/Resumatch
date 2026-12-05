import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { buildApplicationSnapshot, getMissingInformation } from './src/data/applicationSnapshot.js';
import { resolveActiveResume, resumeVersionPrefix } from './src/data/activeResume.js';
import { inspectPdf } from './resumeParser.js';
import { analyzeJobsForCandidate } from './matchAnalysis.js';
import { matchSnapshotFromAnalysis } from './src/data/applicationMatchSnapshot.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function createSubmitApplicationHandler({ supabase, ai, analyze = analyzeJobsForCandidate }) {
  return async (req, res) => {
    const { jobId, applicantDetails, consent, reviewedAnalysis } = req.body || {};
    const fail = (status, message) => res.status(status).json({ success: false, message });
    if (typeof jobId !== 'string' || !uuid.test(jobId) || consent !== true) {
      return fail(400, 'Choose a position and confirm that you agree to share your application details.');
    }
    const candidateId = req.user.id;
    try {
      const { data: profile, error } = await supabase.from('candidate_profiles').select('*')
        .eq('id', candidateId).maybeSingle();
      if (error) throw error;
      if (!profile) return fail(403, 'Only candidates with a saved profile can apply.');

      const { file, error: fileError } = await resolveActiveResume(supabase, candidateId, profile);
      if (fileError) throw fileError;
      const snapshot = buildApplicationSnapshot(profile, req.user, file);
      const missing = getMissingInformation(snapshot);
      if (missing.length) return fail(422, 'Complete your profile before applying: ' + missing.join(', ') + '.');
      if (!isDeepStrictEqual(JSON.parse(JSON.stringify(snapshot)), applicantDetails)) {
        return fail(409, 'Your saved profile changed. Close and reopen the application to review it again.');
      }

      const { data: job, error: jobError } = await supabase.from('job_postings')
        .select('id').eq('id', jobId).eq('status', 'active').eq('is_archived', false)
        .eq('hiring_status', 'open').maybeSingle();
      if (jobError) throw jobError;
      if (!job) return fail(409, 'This position is no longer accepting applications.');

      const analysis = await analyze({ supabase, ai, candidateId, jobIds: [jobId] });
      const matchAnalysis = analysis[jobId];
      const score = matchAnalysis?.score;
      if (!Number.isFinite(score)) return fail(422, 'Upload a readable PDF resume before applying.');
      const matchSnapshot = matchSnapshotFromAnalysis(matchAnalysis);
      if (!matchSnapshot || !isDeepStrictEqual(JSON.parse(JSON.stringify(matchSnapshot)), reviewedAnalysis)) {
        return fail(409, 'Your match analysis changed. Close and reopen Quick Apply to review it again.');
      }

      const bucket = supabase.storage.from('resumes');
      const prefix = resumeVersionPrefix(candidateId);
      let snapshotPath = file.name;
      if (!snapshotPath.startsWith(prefix)) {
        snapshotPath = prefix + randomUUID() + '.pdf';
        const { data: legacyFile, error: downloadError } = await bucket.download(file.name);
        if (downloadError || !legacyFile) return fail(422, 'Upload a readable PDF resume before applying.');
        const buffer = Buffer.from(await legacyFile.arrayBuffer());
        try {
          if (inspectPdf(buffer).encrypted) return fail(422, 'Upload an unprotected PDF resume before applying.');
        } catch {
          return fail(422, 'Upload a readable PDF resume before applying.');
        }
        const { error: copyError } = await bucket.upload(snapshotPath, buffer, { contentType: 'application/pdf', upsert: false });
        if (copyError) throw copyError;
      }

      const { data, error: submitError } = await supabase.rpc('submit_reviewed_application', {
        p_candidate_id: candidateId,
        p_job_id: jobId,
        p_match_score: score,
        p_applicant_details: {
          ...snapshot,
          resumeFilePath: snapshotPath,
          shareConsent: true,
          // The shared match cache changes when the candidate replaces a resume.
          // Keep the explanation beside this application's immutable score.
          matchAnalysis: matchSnapshot,
        },
      });
      if (submitError) {
        if (submitError.code === 'P0001') {
          if (snapshotPath !== file.name) await bucket.remove([snapshotPath]);
          return fail(409, submitError.message);
        }
        throw submitError;
      }
      return res.json({ success: true, data });
    } catch (error) {
      console.error('Application submission failed:', error.message);
      return fail(500, 'Could not submit your application. Check your application status before retrying.');
    }
  };
}

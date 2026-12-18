// Data for the recruiter's applicant heatmap. Locations are resolved to a city,
// province or region centre here, so the browser never receives the text an
// applicant typed or any other application details (BRD NFR-MAP-02).
import { normalizePipelineStage } from './src/data/pipelineStages.js';
import { resolveLocation } from './src/data/phLocations.js';

const PAGE = 1000; // the most rows Supabase returns per request

/** What the map may know about one application. */
export function toMapApplicant(row) {
  // The location saved with the application, else the current profile location.
  const text = String(row.application_location || '').trim() || String(row.candidate_profiles?.location || '').trim();
  return {
    id: row.id,
    jobId: row.job_id,
    jobTitle: row.job_postings?.title || 'Job',
    stage: normalizePipelineStage(row),
    appliedAt: row.applied_at,
    hasLocation: Boolean(text),
    place: resolveLocation(text),
  };
}

export function createApplicantLocationsHandler({ supabase }) {
  return async function applicantLocations(req, res) {
    try {
      const rows = [];
      for (;;) {
        const { data, error } = await supabase.from('applications')
          .select('id, job_id, status, stage, applied_at, application_location:applicant_details->>location, job_postings!inner(title, recruiter_id), candidate_profiles(location)')
          .eq('job_postings.recruiter_id', req.user.id)
          .neq('status', 'Withdrawn')
          .is('deleted_at', null)
          .order('id')
          .range(rows.length, rows.length + PAGE - 1);
        if (error) throw error;
        rows.push(...data);
        if (data.length < PAGE) break;
      }
      res.json({ success: true, data: rows.map(toMapApplicant) });
    } catch (error) {
      console.error('Applicant locations error:', error);
      res.status(500).json({ success: false, message: 'Unable to load applicant locations.' });
    }
  };
}

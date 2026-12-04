import { analyzeJobsForCandidate } from './matchAnalysis.js';

// Recompute stored analyses after a listing changes. The cache hash includes
// the job vector and requirement lines, so unchanged candidates are cheap to skip.
export async function refreshJobMatches({ supabase, ai, jobId, analyze = analyzeJobsForCandidate }) {
  const candidateIds = new Set();
  const pageSize = 500;
  for (const table of ['job_match_analysis', 'applications']) {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from(table).select('candidate_id')
        .eq('job_id', jobId).range(offset, offset + pageSize - 1);
      if (error) throw new Error(`Could not read ${table} for match refresh: ${error.message}`);
      for (const row of data || []) if (row.candidate_id) candidateIds.add(row.candidate_id);
      if ((data || []).length < pageSize) break;
    }
  }
  const candidates = [...candidateIds];
  let failed = 0;
  for (let index = 0; index < candidates.length; index += 2) {
    const results = await Promise.allSettled(candidates.slice(index, index + 2).map((candidateId) =>
      analyze({ supabase, ai, candidateId, jobIds: [jobId] })));
    for (const result of results) if (result.status === 'rejected') {
      failed += 1;
      console.error('Job match refresh failed:', result.reason);
    }
  }
  return { total: candidates.length, failed };
}

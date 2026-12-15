import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { summarizePipeline } from '../data/pipelineTracking';
import { subscribeToTable } from '../data/services/realtimeService';

const PAGE = 1000; // the most rows Supabase returns per request

async function fetchAll(query) {
  const rows = [];
  for (;;) {
    const { data, error } = await query().range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** Live pipeline summary across the recruiter's listings that are not archived. */
export function usePipelineTracking(recruiterId) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const refetch = useCallback(async () => {
    if (!recruiterId) return;
    const request = ++requestId.current;
    try {
      const [applications, history] = await Promise.all([
        fetchAll(() => supabase.from('applications')
          .select('id, status, stage, stage_updated_at, applied_at, interview_at, job_postings!inner(title, recruiter_id, is_archived), candidate_profiles(firstName, lastName, email)')
          .eq('job_postings.recruiter_id', recruiterId).eq('job_postings.is_archived', false).order('id')),
        fetchAll(() => supabase.from('application_stage_history')
          .select('id, application_id, from_stage, to_stage, changed_at, applications!inner(job_postings!inner(recruiter_id, is_archived))')
          .eq('applications.job_postings.recruiter_id', recruiterId)
          .eq('applications.job_postings.is_archived', false).order('id')),
      ]);
      if (request !== requestId.current) return;
      setSummary(summarizePipeline(applications, history));
      setError('');
    } catch (loadError) {
      console.error('Tracking dashboard load error:', loadError);
      if (request === requestId.current) setError('Could not load applicant tracking.');
    }
  }, [recruiterId]);

  useEffect(() => {
    refetch();
    if (!recruiterId) return undefined;
    let timer;
    const unsubscribe = subscribeToTable(`recruiter-tracking-${recruiterId}`, { table: 'applications' }, () => {
      clearTimeout(timer);
      timer = setTimeout(refetch, 500);
    });
    return () => { requestId.current += 1; clearTimeout(timer); unsubscribe(); };
  }, [recruiterId, refetch]);

  return { summary, error, refetch };
}

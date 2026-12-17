import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { PIPELINE_STAGES, STATUS_BY_STAGE, normalizePipelineStage, stageTransitionError, withPrivateDetails } from '../data/pipelineStages';
import { isRejectionReason } from '../data/rejectionReasons';
import { fetchAll } from '../data/services/fetchAll';

const APPLICATION_SELECT = `
  *,
  application_private(notes, rejection_reason),
  job_postings!inner(id, title, recruiter_id, is_archived, hiring_status),
  candidate_profiles(id, firstName, lastName, email, phone, resumeFileUrl)
`;

export function usePipeline(recruiterId, { showArchived = false } = {}) {
  const [applications, setApplications] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [filters, setFilters] = useState({
    jobId: 'all',
    search: '',
    minMatch: 0,
    showArchived,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const requestId = useRef(0);

  const refetch = useCallback(async ({ silent = false } = {}) => {
    if (!recruiterId) return;
    const currentRequest = ++requestId.current;
    // Live updates refresh the board in place instead of replacing it with the loading view.
    if (!silent) { setLoading(true); setError(''); }
    try {
      // Read every page: Supabase returns at most 1,000 rows per request, and a recruiter
      // can have more applications than that across their listings.
      const [jobRows, applicationRows] = await Promise.all([
        fetchAll(() => supabase.from('job_postings')
          .select('id, title, is_archived, hiring_status')
          .eq('recruiter_id', recruiterId)
          .order('created_at', { ascending: false })
          .order('id')),
        fetchAll(() => supabase.from('applications')
          .select(APPLICATION_SELECT)
          .eq('job_postings.recruiter_id', recruiterId)
          .order('applied_at', { ascending: false })
          .order('id')),
      ]);
      if (currentRequest !== requestId.current) return;

      const availableJobs = jobRows.filter((job) => filters.showArchived || !job.is_archived);
      const availableIds = new Set(availableJobs.map((job) => job.id));
      setJobs(availableJobs);
      setApplications(applicationRows
        // Withdrawn applications leave the active pipeline.
        .filter((application) => availableIds.has(application.job_id) && application.status !== 'Withdrawn')
        .map((application) => ({ ...withPrivateDetails(application), stage: normalizePipelineStage(application) })));
    } catch (loadError) {
      console.error('Pipeline load error:', loadError);
      if (currentRequest === requestId.current) setError(loadError.message || 'Unable to load the hiring pipeline.');
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [filters.showArchived, recruiterId]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  useEffect(() => {
    if (!recruiterId) return undefined;
    const channel = supabase
      .channel(`recruiter-pipeline-${recruiterId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'applications' }, () => refetch({ silent: true }))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setError('');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live updates disconnected. Retry loading or refresh the page.');
        }
      });
    return () => { supabase.removeChannel(channel); };
  }, [recruiterId, refetch]);

  const updateFilter = useCallback((key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  }, []);

  // details: a rejection reason string (legacy), or an object with
  // { reason, feedback } for Rejected, or interview_* fields for Interview.
  const moveCandidate = useCallback(async (id, stage, details = {}) => {
    const extra = typeof details === 'string' ? { reason: details } : (details || {});
    const reason = extra.reason || '';
    if (stage === 'rejected' && !isRejectionReason(reason)) {
      setError('Choose a standard rejection reason before moving this applicant.');
      return false;
    }
    const current = applications.find((item) => item.id === id);
    if (!current) { setError('This application is no longer available. Refresh the pipeline.'); return false; }
    const transitionError = stageTransitionError(current.stage, stage, current.status);
    if (transitionError) { setError(transitionError); return false; }
    if (current.stage === stage) return true;
    const previous = current;
    const changes = {
      stage,
      status: STATUS_BY_STAGE[stage],
    };
    if (stage === 'rejected') {
      changes.rejection_reason = reason.trim();
      changes.candidate_feedback = (extra.feedback || '').trim() || null;
    }
    if (stage === 'interview') {
      for (const key of ['interview_at', 'interview_mode', 'interview_location', 'interview_notes']) {
        if (key in extra) changes[key] = extra[key];
      }
    }
    const updated = { ...current, ...changes, stage_updated_at: new Date().toISOString() };

    setError('');
    setApplications((items) => items.map((item) => item.id === id ? updated : item));
    setAnnouncement(`${current.candidate_profiles?.firstName || 'Candidate'} moved to ${PIPELINE_STAGES.find((item) => item.id === stage)?.label}.`);
    const { data: saved, error: updateError } = await supabase
      .from('applications')
      .update(changes)
      .eq('id', id)
      .eq('status', current.status)
      .select('id')
      .maybeSingle();

    if (updateError || !saved) {
      console.error('Pipeline stage update error:', updateError);
      setApplications((items) => items.map((item) => item.id === id ? previous : item));
      setError(updateError?.message || 'This application changed elsewhere. Refresh the pipeline and try again.');
      setAnnouncement('Candidate move failed. The previous stage was restored.');
      return false;
    }
    return true;
  }, [applications]);

  // Edit interview details without changing the stage (the candidate is notified by a DB trigger).
  const updateInterview = useCallback(async (id, fields) => {
    const previous = applications.find((item) => item.id === id);
    if (!previous) return false;
    setApplications((items) => items.map((item) => item.id === id ? { ...item, ...fields } : item));
    const { data: saved, error: updateError } = await supabase.from('applications')
      .update(fields).eq('id', id).eq('status', previous.status).select('id').maybeSingle();
    if (updateError || !saved) {
      setApplications((items) => items.map((item) => item.id === id ? previous : item));
      setError(updateError?.message || 'The application changed. Refresh the pipeline and try again.');
      return false;
    }
    return true;
  }, [applications]);

  const saveNotes = useCallback(async (id, notes) => {
    if (String(notes ?? '').length > 2000) { setError('Recruiter notes must be 2000 characters or fewer.'); return false; }
    const previous = applications.find((item) => item.id === id);
    if (!previous) return false;
    setApplications((items) => items.map((item) => item.id === id ? { ...item, notes } : item));
    const { data: saved, error: updateError } = await supabase.from('applications')
      .update({ notes: notes ?? '' }).eq('id', id).select('id').maybeSingle();
    if (updateError || !saved) {
      setApplications((items) => items.map((item) => item.id === id ? previous : item));
      setError(updateError?.message || 'Unable to save candidate notes. Refresh the pipeline and try again.');
      return false;
    }
    return true;
  }, [applications]);

  const filteredApplications = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return applications.filter((application) => {
      const profile = Array.isArray(application.candidate_profiles)
        ? application.candidate_profiles[0]
        : application.candidate_profiles;
      const name = `${profile?.firstName || ''} ${profile?.lastName || ''}`.toLowerCase();
      const email = (profile?.email || '').toLowerCase();
      return (filters.jobId === 'all' || application.job_id === filters.jobId)
        && (!search || name.includes(search) || email.includes(search))
        && (Number(application.match_score || 0) >= filters.minMatch);
    });
  }, [applications, filters]);

  const groupedByStage = useMemo(() => Object.fromEntries(
    PIPELINE_STAGES.map(({ id }) => [id, filteredApplications.filter((application) => application.stage === id)]),
  ), [filteredApplications]);

  return {
    applications: filteredApplications,
    allApplications: applications,
    groupedByStage,
    jobs,
    filters,
    updateFilter,
    moveCandidate,
    updateInterview,
    saveNotes,
    loading,
    error,
    setError,
    announcement,
    refetch,
  };
}

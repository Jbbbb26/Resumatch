import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { apiFetch } from '../data/services/apiClient.js';
import { fetchPublicEmployers } from '../data/services/publicData.js';
import { DATE_POSTED_OPTIONS } from '../data/jobOptions.js';

// Per-requirement analysis from the server (embeddings + cosine similarity,
// cached in Supabase). Returns {} if the API is unavailable so the list still loads.
export async function fetchMatchAnalyses(jobIds) {
  if (!jobIds.length) return { analyses: {}, error: '' };
  const response = await apiFetch('/api/match-analysis', {
    method: 'POST',
    body: JSON.stringify({ jobIds }),
  });
  if (!response?.success) {
    console.error('Match analysis failed:', response?.message);
    return { analyses: {}, error: response?.message || 'Match analysis is unavailable right now.' };
  }
  return { analyses: response.data || {}, error: '' };
}

const JOB_SELECT = 'id,recruiter_id,title,location,work_type,employment_type,experience_level,job_category,salary_min,salary_max,description,requirements,created_at,status,hiring_status,is_archived';

// Clinical nursing jobs need qualifications that an embedding score cannot verify.
// This is an interim, client-side safeguard. The Supabase recommendation RPC should
// eventually apply mandatory qualification rules itself, too.
const isNursingPosition = (title = '') =>
  /\b(nurse|nursing)\b/i.test(title) &&
  !/\b(software|developer|web|application|programmer)\b/i.test(title);

function getCandidateNursingEvidence(profile) {
  if (!profile) return null; // No profile: don't claim that eligibility was assessed.

  const  resume = profile.resume_data && typeof profile.resume_data === 'object'
    ? profile.resume_data
    : {};

  const skills = [...(Array.isArray(profile.skills) ? profile.skills : []),
    ...(Array.isArray(resume.skills) ? resume.skills : [])];
  const experience = Array.isArray(profile.experience) && profile.experience.length
    ? profile.experience
    : (Array.isArray(resume.experience) ? resume.experience : []);
  const education = Array.isArray(resume.education) ? resume.education : [];

  // Read candidate-provided / parsed qualifications, not job text.
  const hasResumeEvidence = skills.length > 0 || experience.length > 0 || education.length > 0;
  if (!hasResumeEvidence) return null;

  const educationText = JSON.stringify(education).toLowerCase();
  const experienceText = JSON.stringify(experience).toLowerCase();
  const skillsText = JSON.stringify(skills).toLowerCase();

  // A nursing degree / clinical nursing position strongly signals domain relevance.
  if (/\b(bsn|bachelor(?: of science)? (?:in|of) nursing|nursing degree|nursing diploma)\b/i.test(educationText)) return true;
  if (/\b(registered nurse|staff nurse|licensed practical nurse|nurse practitioner|clinical nurse|nursing assistant)\b/i.test(experienceText)) return true;

  // Otherwise require at least TWO relevant clinical skills. Broad abilities such
  // as communication, teamwork and computer skills are not clinical evidence.
  const clinicalSignals = [
    /\b(patient care|patient assessment)\b/i,
    /\b(bls|basic life support|acls|advanced cardiac life support)\b/i,
    /\btriage\b/i,
    /\b(iv therapy|iv administration|intravenous|iv insertion)\b/i,
    /\b(medication administration|administering medication)\b/i,
    /\b(vital signs|clinical assessment)\b/i,
    /\b(nursing care|clinical nursing)\b/i,
  ];
  return clinicalSignals.filter((signal) => signal.test(skillsText) || signal.test(experienceText)).length >= 2;
}

async function fetchJobs(candidateId, jobId, onBaseJobs, recommendationRows = null) {
  let query = supabase
    .from('job_postings')
    .select(JOB_SELECT)
    .eq('status', 'active')
    .eq('is_archived', false)
    .order('created_at', { ascending: false });

  if (jobId) query = query.eq('id', jobId);
  else if (recommendationRows) {
    const ids = recommendationRows.map((row) => row.id);
    if (!ids.length) return [];
    query = query.in('id', ids);
  }
  const { data: rows, error } = await query;
  if (error) throw error;

  const recruiterIds = [...new Set((rows || []).map((job) => job.recruiter_id).filter(Boolean))];
  const companiesPromise = recruiterIds.length
    ? fetchPublicEmployers(recruiterIds)
    : Promise.resolve([]);
  const recommendationsPromise = candidateId ? Promise.all([
    recommendationRows ? Promise.resolve({ data: recommendationRows, error: null }) : supabase.rpc('get_recommended_jobs', {
      p_candidate_id: candidateId,
      match_threshold: 0.4,
      match_count: 10,
    }),
    supabase.from('candidate_profiles')
      .select('skills,experience,resume_data')
      .eq('id', candidateId)
      .maybeSingle(),
  ]) : null;

  const companiesResult = await companiesPromise;
  const companies = new Map(companiesResult.map((employer) => [employer.id, employer.companyName]));
  const baseJobs = (rows || []).map((job) => ({
    ...job,
    company_name: companies.get(job.recruiter_id) || 'Company name not provided',
    match: null,
    matchAnalysis: null,
  }));
  onBaseJobs?.(baseJobs);

  let matchById = new Map();
  let nursingEvidence = null;
  let analyses = {};
  let analysisError = '';
  if (candidateId) {
    const [{ data: recommendations, error: matchError }, { data: profile, error: profileError }] = await recommendationsPromise;
    if (matchError) throw matchError;
    if (profileError) throw profileError;
    nursingEvidence = getCandidateNursingEvidence(profile);
    matchById = new Map((recommendations || []).map((job) => [job.id, {
      match: Math.round(Number(job.similarity || 0) * 100),
      semanticSimilarity: Number(job.similarity),
      matchedKeywords: job.matched_keywords || job.matchedKeywords || null,
    }]));
    // Analyse the recommended jobs (or the one job being opened).
    const visibleIds = new Set((rows || []).map((job) => job.id));
    const analyseIds = jobId ? [jobId] : [...matchById.keys()].filter((id) => visibleIds.has(id));
    ({ analyses, error: analysisError } = await fetchMatchAnalyses(analyseIds));
  }

  return baseJobs.map((job) => {
    const nursingRole = isNursingPosition(job.title);
    const outOfField = candidateId && nursingRole && nursingEvidence === false;
    const unverified = candidateId && nursingRole && nursingEvidence === null;
    const recommended = matchById.get(job.id);
    // Raw whole-resume similarity sits around 60-80% even for unrelated resumes,
    // so the badge shows the per-requirement score from the server instead.
    const matchAnalysis = analyses[job.id] || null;

    return {
      ...job,
      company_name: companies.get(job.recruiter_id) || 'Company name not provided',
      semanticSimilarity: recommended?.semanticSimilarity ?? null,
      aiSimilarity: recommended?.match ?? null,
      matchAnalysis,
      matchAnalysisError: matchAnalysis ? '' : analysisError,
      // Show 0 for clearly unrelated nursing roles; show no score if the
      // candidate has no parsed information to make that determination.
      match: outOfField ? 0 : (unverified ? null : (matchAnalysis?.score ?? null)),
      matched_keywords: outOfField ? [] : (recommended?.matchedKeywords || null),
      qualification_mismatch: Boolean(outOfField),
    };
  });
}

export function useJobs(candidateId, enabled = true) {
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isMatching, setIsMatching] = useState(true);
  const [matchingError, setMatchingError] = useState('');

  const refetch = useCallback(async () => {
    if (!enabled || !candidateId) return;
    setIsLoading(true);
    setError('');
    setIsMatching(true);
    setMatchingError('');
    let baseLoaded = false;
    try {
      const { data: recommendations, error: recommendationError } = await supabase.rpc('get_recommended_jobs', {
        p_candidate_id: candidateId, match_threshold: 0.4, match_count: 10,
      });
      if (recommendationError) throw recommendationError;
      const enrichedJobs = await fetchJobs(candidateId, undefined, (baseJobs) => {
        baseLoaded = true;
        setJobs(baseJobs);
        setIsLoading(false);
      }, recommendations || []);
      setJobs(enrichedJobs);
    } catch (loadError) {
      if (baseLoaded) setMatchingError(loadError.message || 'Unable to load recommendations.');
      else setError(loadError.message || 'Unable to load job listings.');
    } finally {
      setIsLoading(false);
      setIsMatching(false);
    }
  }, [candidateId, enabled]);

  useEffect(() => { refetch(); }, [refetch]);
  return { jobs, setJobs, isLoading, isMatching, error, matchingError, refetch };
}

/** Bounded, server-filtered pages for All jobs. Recommendations load separately. */
export function usePagedJobs(enabled, { keyword = '', location = '', filters, sort = 'newest' } = {}) {
  const PAGE_SIZE = 20;
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(Boolean(enabled));
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);
  const filterKey = JSON.stringify(filters || {});

  const loadPage = useCallback(async (offset = 0) => {
    if (!enabled) return;
    const requestId = ++requestIdRef.current;
    if (offset) setIsLoadingMore(true);
    else { setIsLoading(true); setJobs([]); }
    setError('');
    try {
      const activeFilters = JSON.parse(filterKey);
      let query = supabase.from('job_postings').select(JOB_SELECT, { count: 'exact' })
        .eq('status', 'active').eq('is_archived', false);
      const term = keyword.trim().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%,requirements.ilike.%${term}%`);
      if (location.trim()) query = query.ilike('location', `%${location.trim().replace(/[%_]/g, '')}%`);
      if (activeFilters.workTypes?.length) query = query.in('work_type', activeFilters.workTypes);
      if (activeFilters.employmentTypes?.length) query = query.in('employment_type', activeFilters.employmentTypes);
      if (activeFilters.experienceLevel) query = query.eq('experience_level', activeFilters.experienceLevel);
      if (activeFilters.category) query = query.eq('job_category', activeFilters.category);
      const days = DATE_POSTED_OPTIONS.find((option) => option.value === activeFilters.datePosted)?.days;
      if (days) query = query.gte('created_at', new Date(Date.now() - days * 86400000).toISOString());
      if (activeFilters.salaryMin) query = query.gte('salary_max', Number(String(activeFilters.salaryMin).replace(/[,\s₱]/g, '')));
      if (activeFilters.salaryMax) query = query.lte('salary_min', Number(String(activeFilters.salaryMax).replace(/[,\s₱]/g, '')));
      query = sort === 'salary' ? query.order('salary_max', { ascending: false, nullsFirst: false })
        : query.order('created_at', { ascending: false });
      const { data, error: pageError, count } = await query.order('id').range(offset, offset + PAGE_SIZE - 1);
      if (pageError) throw pageError;
      const rows = data || [];
      const ids = [...new Set(rows.map((job) => job.recruiter_id).filter(Boolean))];
      const companies = ids.length ? await fetchPublicEmployers(ids) : [];
      if (requestId !== requestIdRef.current) return;
      const names = new Map(companies.map((company) => [company.id, company.companyName]));
      const page = rows.map((job) => ({ ...job, company_name: names.get(job.recruiter_id) || 'Company name not provided',
        match: null, matchAnalysis: null }));
      setJobs((current) => offset ? [...current, ...page.filter((row) => !current.some((old) => old.id === row.id))] : page);
      setHasMore(offset + rows.length < (count || 0));
    } catch (loadError) { if (requestId === requestIdRef.current) setError(loadError.message || 'Unable to load jobs.'); }
    finally { if (requestId === requestIdRef.current) { setIsLoading(false); setIsLoadingMore(false); } }
  }, [enabled, filterKey, keyword, location, sort]);

  useEffect(() => { loadPage(); }, [loadPage]);
  return { jobs, setJobs, isLoading, isLoadingMore, hasMore, error,
    loadMore: () => loadPage(jobs.length), refetch: () => loadPage() };
}

export function useJob(jobId, candidateId, enabled = true) {
  const [job, setJob] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(enabled));
  const [error, setError] = useState('');

  const refetch = useCallback(async () => {
    if (!enabled || !jobId || !candidateId) return;
    setIsLoading(true);
    setError('');
    try {
      const jobs = await fetchJobs(candidateId, jobId);
      setJob(jobs[0] || null);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load this job.');
      setJob(null);
    } finally {
      setIsLoading(false);
    }
  }, [candidateId, enabled, jobId]);

  useEffect(() => { refetch(); }, [refetch]);
  return { job, isLoading, error, refetch };
}

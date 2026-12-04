import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { apiFetch } from '../data/services/apiClient.js';
import { fetchPublicEmployers } from '../data/services/publicData.js';
import { DATE_POSTED_OPTIONS } from '../data/jobOptions.js';
import { RECOMMENDATION_CANDIDATE_COUNT } from '../data/recommendations.js';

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

const JOB_SELECT = 'id,recruiter_id,title,location,work_type,employment_type,experience_level,job_category,salary_min,salary_max,description,requirements,required_skills,preferred_skills,created_at,status,hiring_status,is_archived';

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
  const recommendationsPromise = candidateId ? (
    recommendationRows ? Promise.resolve({ data: recommendationRows, error: null }) : supabase.rpc('get_recommended_jobs', {
      p_candidate_id: candidateId,
      match_threshold: 0.4,
      match_count: 10,
    })) : null;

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
  let analyses = {};
  let analysisError = '';
  if (candidateId) {
    const { data: recommendations, error: matchError } = await recommendationsPromise;
    if (matchError) throw matchError;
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
      match: matchAnalysis?.score ?? null,
      matched_keywords: recommended?.matchedKeywords || null,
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
        p_candidate_id: candidateId, match_threshold: 0.4, match_count: RECOMMENDATION_CANDIDATE_COUNT,
      });
      if (recommendationError) throw recommendationError;
      const enrichedJobs = await fetchJobs(candidateId, undefined, (baseJobs) => {
        baseLoaded = true;
        setJobs(baseJobs);
        setIsLoading(false);
      }, recommendations || []);
      setJobs(enrichedJobs);
      setMatchingError(enrichedJobs.find((job) => job.matchAnalysisError)?.matchAnalysisError || '');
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
export function usePagedJobs(enabled, { candidateId, keyword = '', location = '', filters, sort = 'newest' } = {}) {
  const PAGE_SIZE = 20;
  const [jobs, setJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(Boolean(enabled));
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);
  const analysisGenerationRef = useRef(0);
  const matchInFlightRef = useRef(new Map());
  const filterKey = JSON.stringify(filters || {});

  const loadPage = useCallback(async (offset = 0) => {
    if (!enabled) return;
    const requestId = ++requestIdRef.current;
    if (!offset) analysisGenerationRef.current += 1;
    if (offset) setIsLoadingMore(true);
    else { setIsLoading(true); setJobs([]); }
    setError('');
    try {
      const activeFilters = JSON.parse(filterKey);
      const days = DATE_POSTED_OPTIONS.find((option) => option.value === activeFilters.datePosted)?.days;
      const toSalary = (value) => value ? Number(String(value).replace(/[,\s₱]/g, '')) : null;
      const minMatch = Number(activeFilters.minMatch) || 0;
      const hideUnmet = Boolean(activeFilters.hideUnmetRequirements);
      const { data, error: pageError } = await supabase.rpc(minMatch > 0 || hideUnmet ? 'search_candidate_scored_jobs' : 'search_public_jobs', {
        p_keyword: keyword.trim(), p_location: location.trim(),
        p_work_types: activeFilters.workTypes || [],
        p_employment_types: activeFilters.employmentTypes || [],
        p_experience_level: activeFilters.experienceLevel || '',
        p_category: activeFilters.category || '',
        p_salary_min: toSalary(activeFilters.salaryMin), p_salary_max: toSalary(activeFilters.salaryMax),
        p_posted_after: days ? new Date(Date.now() - days * 86400000).toISOString() : null,
        p_sort: sort === 'salary' ? 'salary' : 'newest',
        ...(minMatch > 0 || hideUnmet ? { p_min_match: minMatch, p_hide_unmet: hideUnmet } : {}),
        p_offset: offset, p_limit: PAGE_SIZE + 1,
      });
      if (pageError) throw pageError;
      const rows = (data || []).slice(0, PAGE_SIZE);
      if (requestId !== requestIdRef.current) return;
      const page = rows.map((job) => ({
        ...job,
        match: job.match_analysis?.score ?? null,
        matchAnalysis: job.match_analysis || null,
      }));
      setJobs((current) => offset ? [...current, ...page.filter((row) => !current.some((old) => old.id === row.id))] : page);
      setHasMore((data || []).length > PAGE_SIZE);
    } catch (loadError) { if (requestId === requestIdRef.current) setError(loadError.message || 'Unable to load jobs.'); }
    finally { if (requestId === requestIdRef.current) { setIsLoading(false); setIsLoadingMore(false); } }
  }, [candidateId, enabled, filterKey, keyword, location, sort]);

  const requestMatch = useCallback(async (jobId) => {
    if (!enabled || !candidateId) return;
    const generation = analysisGenerationRef.current;
    if (matchInFlightRef.current.get(jobId) === generation) return;
    matchInFlightRef.current.set(jobId, generation);
    setJobs((current) => current.map((job) => job.id === jobId && job.match == null && !job.matchAnalysis
      ? { ...job, matchPending: true, matchError: '' } : job));
    try {
      const { analyses, error: analysisError } = await fetchMatchAnalyses([jobId]);
      if (generation !== analysisGenerationRef.current) return;
      setJobs((current) => current.map((job) => {
        if (job.id !== jobId) return job;
        const analysis = analyses[jobId];
        return analysis
          ? { ...job, match: analysis.score, matchAnalysis: analysis, matchPending: false, matchError: '' }
          : { ...job, matchPending: false, matchError: analysisError || 'Match analysis is unavailable.' };
      }));
    } catch (analysisError) {
      if (generation === analysisGenerationRef.current) {
        setJobs((current) => current.map((job) => job.id === jobId
          ? { ...job, matchPending: false, matchError: analysisError.message || 'Match analysis is unavailable.' } : job));
      }
    } finally {
      if (matchInFlightRef.current.get(jobId) === generation) matchInFlightRef.current.delete(jobId);
    }
  }, [candidateId, enabled]);

  useEffect(() => { loadPage(); }, [loadPage]);
  return { jobs, setJobs, isLoading, isLoadingMore, hasMore, error,
    loadMore: () => loadPage(jobs.length), refetch: () => loadPage(), requestMatch };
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

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient.js';

const SAVED_JOB_SELECT = 'id,job_posting_id,created_at';

export function useSavedJob({ jobId, userId, initialSaved, onChange }) {
  const [savedRecord, setSavedRecord] = useState(initialSaved || null);
  const [isLoading, setIsLoading] = useState(initialSaved === undefined);
  const [error, setError] = useState('');
  const pendingRef = useRef(false);

  useEffect(() => {
    if (initialSaved !== undefined) {
      setSavedRecord(initialSaved || null);
      setIsLoading(false);
      return;
    }
    if (!jobId || !userId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      const { data, error: queryError } = await supabase
        .from('saved_jobs')
        .select(SAVED_JOB_SELECT)
        .eq('candidate_id', userId)
        .eq('job_posting_id', jobId)
        .maybeSingle();
      if (cancelled) return;
      if (queryError) setError(queryError.message);
      else setSavedRecord(data);
      setIsLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [initialSaved, jobId, userId]);

  const toggle = useCallback(async () => {
    if (!jobId || !userId || isLoading || pendingRef.current) return false;
    pendingRef.current = true;
    setIsLoading(true);
    setError('');
    const previous = savedRecord;
    setSavedRecord(previous ? null : { id: `pending:${jobId}`, job_posting_id: jobId });
    try {
      if (previous) {
        const { error: deleteError } = await supabase
          .from('saved_jobs')
          .delete()
          .eq('id', previous.id)
          .eq('candidate_id', userId);
        if (deleteError) throw deleteError;
        onChange?.(null, false);
      } else {
        const { data, error: insertError } = await supabase
          .from('saved_jobs')
          .insert([{ candidate_id: userId, job_posting_id: jobId }])
          .select(SAVED_JOB_SELECT)
          .single();
        if (insertError) throw insertError;
        setSavedRecord(data);
        onChange?.(data, true);
      }
      return true;
    } catch (saveError) {
      setSavedRecord(previous);
      setError(saveError.message || 'Unable to update saved job.');
      return false;
    } finally {
      pendingRef.current = false;
      setIsLoading(false);
    }
  }, [isLoading, jobId, onChange, savedRecord, userId]);

  return { isSaved: Boolean(savedRecord), savedRecord, isLoading, error, toggle };
}

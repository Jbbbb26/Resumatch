import { useCallback, useRef, useState } from 'react';
import { apiFetch } from '../data/services/apiClient.js';

export function useApplyToJob({ job, userId, onSuccess }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const pending = useRef(false);
  const apply = useCallback(async (applicantDetails, consent, reviewedAnalysis) => {
    if (pending.current) return { success: false, error: 'An application is already being submitted.' };
    if (!job || !userId) return { success: false, error: 'Please sign in as a candidate to apply.' };
    if (job.is_archived || (job.hiring_status || 'open') !== 'open') {
      const message = 'This position is no longer accepting applications.';
      setError(message);
      return { success: false, error: message };
    }

    pending.current = true;
    setIsSubmitting(true);
    setError('');
    try {
      const result = await apiFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify({ jobId: job.id, applicantDetails, consent, reviewedAnalysis }),
      });
      if (!result.success) throw new Error(result.message);
      const data = result.data;
      await onSuccess?.(data);
      return { success: true, data };
    } catch (submitError) {
      const message = submitError.message || 'We could not submit your application. Please try again.';
      setError(message);
      return { success: false, error: message };
    } finally {
      pending.current = false;
      setIsSubmitting(false);
    }
  }, [job, onSuccess, userId]);

  return { apply, isSubmitting, error, setError };
}

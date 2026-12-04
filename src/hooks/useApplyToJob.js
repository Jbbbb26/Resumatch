import { useCallback, useState } from 'react';
import { supabase } from '../../supabaseClient.js';
import { calculateMatchScore } from '../data/services/matchScoring.js';
import { validateEmail, validateLocation, validateName, validatePhone, validateWebUrl } from '../data/validation.js';

export function useApplyToJob({ job, userId, onSuccess }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const apply = useCallback(async (applicantDetails) => {
    if (!job || !userId) return { success: false, error: 'Please sign in as a candidate to apply.' };
    if (job.is_archived || (job.hiring_status || 'open') !== 'open') {
      const message = 'This position is no longer accepting applications.';
      setError(message);
      return { success: false, error: message };
    }

    const validationError = [
      validateName(applicantDetails?.fullName),
      validateEmail(applicantDetails?.email),
      validatePhone(applicantDetails?.phone),
      validateLocation(applicantDetails?.location, 'Location'),
      validateWebUrl(applicantDetails?.profileUrl, 'Portfolio URL'),
    ].find(Boolean);
    if (validationError) {
      setError(validationError);
      return { success: false, error: validationError };
    }

    setIsSubmitting(true);
    setError('');
    try {
      // Prefer the server's per-requirement embedding score, so recruiters see the
      // same number the candidate saw. Fall back to the local estimate if it is missing.
      let score = job.matchAnalysis?.score;
      if (!Number.isFinite(score)) {
        const fallback = calculateMatchScore({
          applicant: applicantDetails,
          job,
          semanticSimilarity: job.semanticSimilarity,
        });
        score = fallback.score;
        if (import.meta.env.DEV) console.log('Applicant match score breakdown (fallback):', fallback.breakdown);
      }
      const { data, error: applyError } = await supabase.rpc('apply_to_job', {
        p_job_id: job.id,
        p_match_score: score,
        p_applicant_details: applicantDetails,
      });
      if (applyError) throw applyError;
      await onSuccess?.(data);
      return { success: true, data };
    } catch (submitError) {
      const message = submitError.message || 'We could not submit your application. Please try again.';
      setError(message);
      return { success: false, error: message };
    } finally {
      setIsSubmitting(false);
    }
  }, [job, onSuccess, userId]);

  return { apply, isSubmitting, error, setError };
}

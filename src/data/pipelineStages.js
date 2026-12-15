/**
 * @typedef {'applied'|'screening'|'interview'|'offer'|'hired'|'rejected'} PipelineStage
 * @typedef {{ id: number|string, application_id: string, from_stage: PipelineStage|null, to_stage: PipelineStage|'withdrawn', changed_by: string|null, changed_at: string, note: string|null }} StageHistory
 * @typedef {{ id: string, stage: PipelineStage, stage_updated_at: string, rejection_reason: string|null, notes: string|null, status: string, match_score: number|null, applied_at: string, candidate_id: string, job_id: string, job_postings: Object, candidate_profiles: Object }} PipelineApplication
 */

/** @type {{ id: PipelineStage, label: string, color: string }[]} */
export const PIPELINE_STAGES = [
  { id: 'applied', label: 'Applied', color: 'blue' },
  { id: 'screening', label: 'Screening', color: 'orange' },
  { id: 'interview', label: 'Interview', color: 'violet' },
  { id: 'offer', label: 'Offer', color: 'emerald' },
  { id: 'hired', label: 'Hired', color: 'green' },
  { id: 'rejected', label: 'Rejected', color: 'slate' },
];

/** Label for a stage in the history, which also records withdrawals. */
export const historyStageLabel = (stage) => (stage === 'withdrawn' ? 'Withdrawn'
  : PIPELINE_STAGES.find((item) => item.id === stage)?.label || stage || 'Unknown');

export const STATUS_BY_STAGE = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
};

const ACTIVE_STAGE_ORDER = ['applied', 'screening', 'interview', 'offer', 'hired'];

export function stageTransitionError(currentStage, nextStage, status) {
  const current = String(currentStage || '').toLowerCase();
  const next = String(nextStage || '').toLowerCase();
  if (!PIPELINE_STAGES.some((stage) => stage.id === next)) return 'Choose a valid pipeline stage.';
  if (current === next) return null;
  if (['withdrawn', 'withdraw', 'rejected', 'hired'].includes(String(status || '').toLowerCase()) || current === 'rejected' || current === 'hired') {
    return 'This application is closed and cannot move to another stage.';
  }
  if (next === 'rejected') return null;
  const currentIndex = ACTIVE_STAGE_ORDER.indexOf(current);
  const nextIndex = ACTIVE_STAGE_ORDER.indexOf(next);
  if (nextIndex <= currentIndex) {
    return 'Applicants can only move forward in the pipeline.';
  }
  if (currentIndex !== -1 && nextIndex !== currentIndex + 1) {
    return `Move applicants one stage at a time. The next stage is ${STATUS_BY_STAGE[ACTIVE_STAGE_ORDER[currentIndex + 1]]}.`;
  }
  return null;
}

export const availableNextStages = (application) => PIPELINE_STAGES.filter((stage) =>
  stage.id !== application.stage && !stageTransitionError(application.stage, stage.id, application.status));

/** The single stage an application can advance to, or null when it is closed or hired. */
export const nextPipelineStage = (application) =>
  availableNextStages(application).find((stage) => stage.id !== 'rejected') || null;

/** Whether the application can still be moved to Rejected. */
export const canRejectApplication = (application) =>
  availableNextStages(application).some((stage) => stage.id === 'rejected');

export const terminalMessageStatus = (application) => {
  const status = String(application?.status || '').toLowerCase();
  const stage = String(application?.stage || '').toLowerCase();
  if (status === 'withdrawn' || status === 'withdraw') return 'Withdrawn';
  if (status === 'rejected' || stage === 'rejected') return 'Rejected';
  if (status === 'hired' || stage === 'hired') return 'Hired';
  return null;
};

export const normalizePipelineStage = (application) => {
  const stage = application.stage?.toLowerCase();
  if (PIPELINE_STAGES.some((item) => item.id === stage)) return stage;
  const status = application.status?.toLowerCase();
  return PIPELINE_STAGES.some((item) => item.id === status) ? status : 'applied';
};

/** Brings the recruiter-only details, kept in their own table, onto the application. */
export const withPrivateDetails = ({ application_private: details, ...application }) => ({
  ...application,
  notes: details?.notes ?? null,
  rejection_reason: details?.rejection_reason ?? null,
});

export const getPipelinePerson = (application) => {
  const rawProfile = application.candidate_profiles;
  const candidate = (Array.isArray(rawProfile) ? rawProfile[0] : rawProfile) || {};
  const name = [candidate.firstName, candidate.lastName].filter(Boolean).join(' ').trim()
    || candidate.email?.split('@')[0]
    || 'Candidate';
  const parts = name.split(/\s+/);
  return {
    candidate,
    name,
    initials: parts.length > 1
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : name.slice(0, 2).toUpperCase(),
    email: candidate.email || '',
  };
};

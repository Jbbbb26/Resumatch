// Recruiter tracking dashboard: what is happening across all active job listings.
import { getPipelinePerson, historyStageLabel, normalizePipelineStage, PIPELINE_STAGES } from './pipelineStages.js';

const DAY_MS = 86_400_000;
export const STALLED_AFTER_DAYS = 7;

const PATH = ['applied', 'screening', 'interview', 'offer', 'hired'];
const isWithdrawn = (application) => /^withdraw/i.test(application.status || '');

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * @param {object[]} applications  applications to the recruiter's active listings
 * @param {{ id, application_id, from_stage, to_stage, changed_at }[]} history
 */
export function summarizePipeline(applications, history, now = Date.now()) {
  const current = applications.filter((item) => !isWithdrawn(item))
    .map((item) => ({ ...item, stage: normalizePipelineStage(item) }));
  const byId = new Map(current.map((item) => [item.id, item]));
  const moves = history.filter((item) => byId.has(item.application_id));

  // The furthest stage each applicant reached, so people rejected later still
  // count towards the stages they passed.
  const furthest = new Map(current.map((item) => [item.id, Math.max(0, PATH.indexOf(item.stage))]));
  for (const move of moves) {
    const reached = Math.max(PATH.indexOf(move.from_stage), PATH.indexOf(move.to_stage));
    if (reached > furthest.get(move.application_id)) furthest.set(move.application_id, reached);
  }
  const reachedCount = PATH.map((_, index) => [...furthest.values()].filter((value) => value >= index).length);

  const daysInStage = (item) => Math.max(0, (now - new Date(item.stage_updated_at || item.applied_at)) / DAY_MS);

  const stages = PIPELINE_STAGES.map(({ id, label }) => {
    const inStage = current.filter((item) => item.stage === id);
    const isOpen = !['hired', 'rejected'].includes(id);
    const index = PATH.indexOf(id);
    return {
      id, label,
      count: inStage.length,
      // Share of the applicants who reached the previous stage that also reached this one.
      progressionRate: index > 0 && reachedCount[index - 1]
        ? Math.round((reachedCount[index] / reachedCount[index - 1]) * 100) : null,
      medianDays: isOpen ? median(inStage.map(daysInStage)) : null,
      stalled: isOpen ? inStage.filter((item) => daysInStage(item) > STALLED_AFTER_DAYS).length : 0,
    };
  });

  // The stage holding up the most people. Ties go to the one they have waited in longest.
  const bottleneck = stages.filter((stage) => stage.stalled > 0)
    .sort((a, b) => b.stalled - a.stalled || b.medianDays - a.medianDays)[0] || null;

  const inStage = (id) => current.filter((item) => item.stage === id);
  const interviews = inStage('interview');
  const pending = [
    ['review', 'New applications to review', inStage('applied').length],
    ['screening', 'Screenings to decide', inStage('screening').length],
    ['schedule', 'Interviews to schedule', interviews.filter((item) => !item.interview_at).length],
    ['feedback', 'Past interviews to decide', interviews.filter((item) => item.interview_at && new Date(item.interview_at) < now).length],
    ['offer', 'Offers awaiting an outcome', inStage('offer').length],
  ].map(([id, label, count]) => ({ id, label, count })).filter((item) => item.count > 0);

  // Withdrawn applicants leave the counts above, but the recruiter still sees what happened.
  const all = new Map(applications.map((item) => [item.id, item]));
  const activity = history.filter((move) => all.has(move.application_id)).map((move) => {
    const application = all.get(move.application_id);
    return {
      id: move.id,
      name: getPipelinePerson(application).name,
      jobTitle: application.job_postings?.title || 'a role',
      type: move.to_stage === 'withdrawn' ? 'withdrew'
        : move.to_stage !== 'applied' ? 'moved'
          : move.from_stage ? 'reapplied' : 'applied',
      from: move.from_stage ? historyStageLabel(move.from_stage) : null,
      to: historyStageLabel(move.to_stage),
      at: move.changed_at,
    };
  }).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);

  return { total: current.length, stages, bottleneck, pending, activity };
}

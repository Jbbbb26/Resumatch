import { canRejectApplication, getPipelinePerson, nextPipelineStage } from '../../../data/pipelineStages';

const matchStyle = (score, isDarkMode) => {
  if (score >= 75) return isDarkMode ? 'bg-[#4fa784]/15 text-[#74c49f]' : 'bg-emerald-50 text-emerald-700';
  if (score >= 50) return isDarkMode ? 'bg-amber-400/10 text-amber-300' : 'bg-amber-50 text-amber-700';
  return isDarkMode ? 'bg-white/10 text-slate-400' : 'bg-slate-100 text-slate-500';
};

const formatAppliedDate = (date) => date
  ? `Applied ${new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  : 'Application date unavailable';

// Applicants move one stage at a time (Applied → Screening → Interview → Offer → Hired),
// so the card offers only "Next" and, while the application is open, "Reject".
export function CandidateCard({ application, isDarkMode, onView, onMove, onRequestReject }) {
  const person = getPipelinePerson(application);
  const score = Math.round(Number(application.match_score || 0));
  const nextStage = nextPipelineStage(application);
  const canReject = canRejectApplication(application);
  const cardClass = `relative rounded-xl border p-3 shadow-sm transition-shadow ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-white'} hover:shadow-md`;
  const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ea6036]';

  return (
    <article
      tabIndex={0}
      aria-label={`${person.name}, ${application.job_postings?.title || 'Job'}, ${score}% match`}
      className={`${cardClass} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]`}
    >
      <div className="flex items-start gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#ea6036] text-xs font-bold text-white">{person.initials}</div>
        <div className="min-w-0 flex-1">
          <div className={`truncate text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{person.name}</div>
          <div className={`mt-0.5 truncate text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{application.job_postings?.title || 'Job listing'}</div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${matchStyle(score, isDarkMode)}`}>{score}%</span>
      </div>
      <div className={`mt-3 flex items-center justify-between gap-2 text-[11px] ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
        <span>{formatAppliedDate(application.applied_at)}</span>
        <button
          type="button"
          onClick={() => onView(application)}
          aria-label={`View ${person.name}`}
          className={`rounded-md px-2 py-1 font-bold text-[#ea6036] hover:bg-[#ea6036]/10 ${focusRing}`}
        >
          View
        </button>
      </div>
      {(nextStage || canReject) && (
        <div className="mt-2 flex items-center gap-1.5">
          {nextStage && (
            <button
              type="button"
              onClick={() => onMove(application.id, nextStage.id)}
              aria-label={`Move ${person.name} to ${nextStage.label}`}
              title={`Move to ${nextStage.label}`}
              className={`flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#ea6036] px-2 py-1.5 text-[11px] font-bold text-white hover:bg-[#d8552e] ${focusRing}`}
            >
              Next: {nextStage.label}
              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
            </button>
          )}
          {canReject && (
            <button
              type="button"
              onClick={() => onRequestReject(application)}
              aria-label={`Reject ${person.name}`}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${isDarkMode ? 'border-white/10 text-slate-300 hover:border-red-400/50 hover:text-red-300' : 'border-slate-200 text-slate-600 hover:border-red-300 hover:text-red-600'} ${focusRing}`}
            >
              Reject
            </button>
          )}
        </div>
      )}
    </article>
  );
}

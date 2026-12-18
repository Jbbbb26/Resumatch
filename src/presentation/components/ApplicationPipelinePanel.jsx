// Dashboard panel: where each of the candidate's applications stands in the
// hiring pipeline (Applied → Screening → Interview → Offer → Hired).

const STEPS = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'];
const CLOSED = ['Rejected', 'Withdrawn'];
const MAX_ROWS = 4;

const STEP_HINTS = {
  Applied: 'Sent to the recruiter',
  Screening: 'Recruiter is reviewing',
  Interview: 'Interview stage',
  Offer: 'You have an offer',
  Hired: 'Hired',
  Rejected: 'Not selected',
  Withdrawn: 'You withdrew',
};

const formatDate = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

function StepBar({ status, isDarkMode }) {
  const stepIndex = STEPS.indexOf(status);
  return (
    <ol className="mt-3 flex items-start gap-1" aria-label={`Stage: ${status}`}>
      {STEPS.map((step, index) => {
        const done = index <= stepIndex;
        const current = index === stepIndex;
        return (
          <li key={step} className="flex min-w-0 flex-1 flex-col gap-1">
            <span aria-hidden="true" className={`h-1.5 w-full rounded-full ${done ? 'bg-[#4fa784]' : isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
            <span className={`truncate text-[9px] font-semibold uppercase tracking-wide ${current
              ? 'text-[#4fa784]'
              : isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
              {step}
              {current && <span className="sr-only"> (current stage)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function ApplicationPipelinePanel({ applications, isLoading, error, hasMore, isDarkMode, onRetry, onSelect, onViewAll, onBrowse }) {
  const counts = Object.fromEntries([...STEPS, ...CLOSED].map((step) => [step, 0]));
  applications.forEach((application) => {
    if (application.status in counts) counts[application.status] += 1;
  });
  // Open applications first, most recently updated on top; closed ones after.
  const ordered = [...applications].sort((a, b) => {
    const closedA = CLOSED.includes(a.status);
    const closedB = CLOSED.includes(b.status);
    if (closedA !== closedB) return closedA ? 1 : -1;
    return Date.parse(b.statusUpdatedAt || b.appliedAt || 0) - Date.parse(a.statusUpdatedAt || a.appliedAt || 0);
  });
  const rows = ordered.slice(0, MAX_ROWS);
  const closedCount = counts.Rejected + counts.Withdrawn;

  const card = isDarkMode ? 'border-white/10 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm';
  const heading = isDarkMode ? 'text-white' : 'text-slate-900';
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  return (
    <section aria-labelledby="application-pipeline-heading" className="mb-8">
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 id="application-pipeline-heading" className={`text-xl font-serif ${heading}`}>Application status</h2>
        {applications.length > 0 && (
          <button type="button" onClick={onViewAll} className="text-xs font-semibold text-[#ea6036] hover:underline">
            View all{hasMore ? '' : ` (${applications.length})`}
          </button>
        )}
      </div>

      <div className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
        {error ? (
          <div role="alert" className={`text-sm ${muted}`}>
            <p>Could not load your applications.</p>
            <button type="button" onClick={onRetry} className="mt-2 font-bold text-[#ea6036] hover:underline">Retry</button>
          </div>
        ) : isLoading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading applications">
            <div className={`h-14 animate-pulse rounded-xl ${isDarkMode ? 'bg-white/5' : 'bg-slate-100'}`} />
            <div className={`h-16 animate-pulse rounded-xl ${isDarkMode ? 'bg-white/5' : 'bg-slate-100'}`} />
          </div>
        ) : applications.length === 0 ? (
          <div className="py-4 text-center">
            <p className={`text-sm ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>You haven't applied to any jobs yet.</p>
            <p className={`mt-1 text-xs ${muted}`}>Apply to a job and you can follow its progress here.</p>
            <button type="button" onClick={onBrowse} className="mt-3 text-sm font-bold text-[#ea6036] hover:underline">Browse jobs</button>
          </div>
        ) : (
          <>
            {/* Stage totals */}
            <ol className="grid grid-cols-5 gap-1.5" aria-label="Applications per stage">
              {STEPS.map((step) => {
                const count = counts[step];
                return (
                  <li key={step} className={`rounded-xl px-1 py-2 text-center ${count
                    ? isDarkMode ? 'bg-[#4fa784]/15' : 'bg-emerald-50'
                    : isDarkMode ? 'bg-white/[0.03]' : 'bg-slate-50'}`}>
                    <span className={`block font-serif text-xl font-bold leading-none ${count
                      ? isDarkMode ? 'text-[#75c5a3]' : 'text-emerald-700'
                      : isDarkMode ? 'text-slate-600' : 'text-slate-300'}`}>{count}</span>
                    <span className={`mt-1 block truncate text-[9px] font-semibold uppercase tracking-wide ${muted}`}>{step}</span>
                  </li>
                );
              })}
            </ol>
            {closedCount > 0 && (
              <p className={`mt-2 text-[11px] ${muted}`}>
                {[counts.Rejected && `${counts.Rejected} not selected`, counts.Withdrawn && `${counts.Withdrawn} withdrawn`].filter(Boolean).join(' · ')}
              </p>
            )}

            {/* Most recent applications */}
            <ul className={`mt-4 divide-y ${isDarkMode ? 'divide-white/5' : 'divide-slate-100'}`}>
              {rows.map((application) => {
                const closed = CLOSED.includes(application.status);
                return (
                  <li key={application.id}>
                    <button type="button" onClick={() => onSelect(application)}
                      className={`-mx-2 block w-[calc(100%+1rem)] rounded-xl px-2 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ea6036] ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`}
                      aria-label={`${application.jobTitle}: ${application.status}. View application details`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={`truncate text-sm font-semibold ${heading}`}>{application.jobTitle}</p>
                          <p className={`truncate text-xs ${muted}`}>
                            {[application.company !== '—' && application.company, `Applied ${formatDate(application.appliedAt)}`].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${application.status === 'Rejected'
                          ? isDarkMode ? 'bg-red-500/15 text-red-300' : 'bg-red-50 text-red-700'
                          : closed
                            ? isDarkMode ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600'
                            : isDarkMode ? 'bg-[#4fa784]/15 text-[#75c5a3]' : 'bg-emerald-50 text-emerald-700'}`}>
                          {application.status}
                        </span>
                      </div>
                      {closed ? (
                        <p className={`mt-2 text-xs ${muted}`}>
                          {STEP_HINTS[application.status]}{application.statusUpdatedAt ? ` · ${formatDate(application.statusUpdatedAt)}` : ''}
                        </p>
                      ) : (
                        <StepBar status={application.status} isDarkMode={isDarkMode} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {applications.length > MAX_ROWS && (
              <button type="button" onClick={onViewAll} className={`mt-1 w-full pt-2 text-center text-xs font-semibold hover:underline ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                See all applications
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

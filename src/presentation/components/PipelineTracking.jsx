import React from 'react';
import { STALLED_AFTER_DAYS } from '../../data/pipelineTracking';

const formatDays = (days) => {
  if (days === null) return '—';
  if (days < 1) return '< 1 day';
  const rounded = Math.round(days);
  return `${rounded} day${rounded === 1 ? '' : 's'}`;
};

const styles = (isDarkMode) => ({
  card: `rounded-2xl border p-6 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm'}`,
  heading: `font-serif text-lg ${isDarkMode ? 'text-white' : 'text-slate-900'}`,
  muted: isDarkMode ? 'text-slate-400' : 'text-slate-500',
  text: isDarkMode ? 'text-slate-200' : 'text-slate-700',
  divider: isDarkMode ? 'border-white/5' : 'border-slate-100',
});

/** Applicants per stage, how many move on, where they wait, and what needs doing. */
export function PipelineTracking({ summary, error, onRetry, onOpenPipeline, isDarkMode }) {
  const { card, heading, muted, text, divider } = styles(isDarkMode);

  if (!summary) {
    return (
      <div className={`${card} mb-6`}>
        <h2 className={heading}>Applicant tracking</h2>
        {error
          ? <p role="alert" className={`mt-3 text-sm ${muted}`}>{error} <button type="button" onClick={onRetry} className="font-semibold text-[#ea6036] hover:underline">Try again</button></p>
          : <p role="status" className={`mt-3 text-sm ${muted}`}>Loading applicant tracking…</p>}
      </div>
    );
  }

  const { stages, bottleneck, pending, total } = summary;
  const largest = Math.max(1, ...stages.map((stage) => stage.count));

  return (
    <div className="mb-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
      <section className={`${card} min-w-0`} aria-labelledby="tracking-title">
        <h2 id="tracking-title" className={heading}>Applicant tracking</h2>
        <p className={`mt-1 text-xs ${muted}`}>{total} applicant{total === 1 ? '' : 's'} across listings that are not archived. Withdrawn applications are not counted.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className={`text-xs ${muted}`}>
                <th scope="col" className="w-24 pb-2 font-medium">Stage</th>
                <th scope="col" className="pb-2 font-medium">Applicants now</th>
                <th scope="col" className="w-32 pb-2 text-right font-medium" title="Of the applicants who reached the previous stage, the share who reached this one">From previous</th>
                <th scope="col" className="w-28 pb-2 text-right font-medium" title="Median time current applicants have been in this stage">Typical wait</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((stage) => (
                <tr key={stage.id} className={`border-t ${divider}`}>
                  <th scope="row" className={`py-2.5 font-semibold ${text}`}>{stage.label}</th>
                  <td className="py-2.5">
                    <div className="flex items-center gap-2 pr-8">
                      {stage.count > 0 && <div aria-hidden="true" className="h-4 min-w-1 rounded-r bg-[#4fa784]" style={{ width: `${(stage.count / largest) * 100}%` }} />}
                      <span className={`font-semibold tabular-nums ${text}`}>{stage.count}</span>
                    </div>
                  </td>
                  <td className={`py-2.5 text-right tabular-nums ${muted}`}>{stage.progressionRate === null ? '—' : `${stage.progressionRate}%`}</td>
                  <td className={`py-2.5 text-right tabular-nums ${muted}`}>{formatDays(stage.medianDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`mt-4 text-xs ${bottleneck ? (isDarkMode ? 'text-amber-300' : 'text-amber-800') : muted}`}>
          {bottleneck
            ? <><span aria-hidden="true">⚠ </span><strong>Bottleneck: {bottleneck.label}.</strong> {bottleneck.stalled} applicant{bottleneck.stalled === 1 ? ' has' : 's have'} waited there more than {STALLED_AFTER_DAYS} days.</>
            : `No bottleneck: nobody has waited more than ${STALLED_AFTER_DAYS} days in a stage.`}
        </p>
        {error && <p role="alert" className={`mt-2 text-xs ${muted}`}>These numbers may be out of date. <button type="button" onClick={onRetry} className="font-semibold text-[#ea6036] hover:underline">Refresh</button></p>}
      </section>

      <section className={`${card} self-start`} aria-labelledby="pending-title">
        <div className="flex items-center justify-between gap-3">
          <h2 id="pending-title" className={heading}>Pending actions</h2>
          <button type="button" onClick={onOpenPipeline} className="text-xs font-semibold text-[#ea6036] hover:underline">Open pipeline</button>
        </div>
        {pending.length === 0 ? <p className={`mt-3 text-sm ${muted}`}>Nothing is waiting for you.</p> : (
          <ul className="mt-2">
            {pending.map((item) => (
              <li key={item.id} className={`flex items-center justify-between gap-4 border-b py-3 text-sm last:border-0 ${divider} ${text}`}>
                {item.label}<span className="font-bold tabular-nums">{item.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The latest applications and stage changes. */
export function PipelineActivity({ summary, isDarkMode }) {
  const { card, heading, muted, text, divider } = styles(isDarkMode);
  return (
    <section className={`${card} self-start`} aria-labelledby="activity-title">
      <h2 id="activity-title" className={`mb-2 ${heading}`}>Recent activity</h2>
      {!summary?.activity.length ? <p className={`py-4 text-sm ${muted}`}>{summary ? 'No candidate activity yet.' : 'No activity to show.'}</p> : (
        <ul>
          {summary.activity.map((item) => (
            <li key={item.id} className={`border-b py-3 text-sm last:border-0 ${divider} ${text}`}>
              <strong>{item.name}</strong>{' '}
              {{
                moved: `moved from ${item.from} to ${item.to}`,
                withdrew: `withdrew at ${item.from}`,
                reapplied: 'applied again',
                applied: 'applied',
              }[item.type]}
              <div className={`mt-1 text-[11px] ${muted}`}>{item.jobTitle} · {new Date(item.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

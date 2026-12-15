import React from 'react';

/** Completion percentage with a button for each required item that is still missing. */
export function ProfileCompletionMeter({ completion, onSelect, isDarkMode, className = '' }) {
  const { percent, missing } = completion;
  return (
    <section aria-label="Profile completion" className={`rounded-2xl border p-4 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'} ${className}`}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className={`font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Profile completion</span>
        <span className={`font-bold ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-700'}`}>{percent}%</span>
      </div>
      <div role="progressbar" aria-label="Profile completion" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
        className={`mt-2 h-2 overflow-hidden rounded-full ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`}>
        <div className="h-full rounded-full bg-[#4fa784] transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      {missing.length > 0 && (
        <div className={`mt-3 flex flex-wrap items-center gap-2 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
          <span>Still missing:</span>
          {missing.map((item) => (
            <button key={item.id} type="button" onClick={() => onSelect(item.section)}
              className={`rounded-lg border px-2.5 py-1 font-semibold transition-colors ${isDarkMode ? 'border-white/10 text-slate-200 hover:bg-white/5' : 'border-slate-300 bg-white text-slate-700 hover:border-[#ea6036]'}`}>
              + {item.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

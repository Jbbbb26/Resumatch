import { useEffect, useRef, useState } from 'react';
import { downloadJobImportCsvTemplate, MAX_IMPORT_ROWS, readJobImportFile } from '../../data/jobImport';

/**
 * Bulk-publish job listings from a CSV file.
 * onPublish(form) → { success, data?, message? } publishes one job.
 * onDone(publishedJobs) is called after an import run so lists can refresh.
 */
export function JobImportModal({ isDarkMode, onPublish, onDone, onClose }) {
  const [rows, setRows] = useState(null); // [{ rowNumber, form, errors, message, result? }]
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [isReading, setIsReading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(null); // { done, total }
  const [isFinished, setIsFinished] = useState(false);
  const inputRef = useRef(null);
  const isImporting = Boolean(progress) && !isFinished;

  const requestClose = () => { if (!isImporting) onClose(); };
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const validRows = (rows || []).filter((row) => !row.message);
  const invalidRows = (rows || []).filter((row) => row.message);

  const downloadTemplate = async (download) => {
    setIsDownloading(true);
    setFileError('');
    try {
      await download();
    } catch (error) {
      setFileError(error?.message || 'The template could not be created.');
    } finally {
      setIsDownloading(false);
    }
  };

  const chooseFile = async (file) => {
    if (!file) return;
    setFileName(file.name);
    setFileError('');
    setRows(null);
    setProgress(null);
    setIsFinished(false);
    setIsReading(true);
    try {
      setRows(await readJobImportFile(file));
    } catch (error) {
      setFileError(error?.message || 'This file could not be read.');
    } finally {
      setIsReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const publish = async () => {
    const queue = validRows;
    if (!queue.length) return;
    setProgress({ done: 0, total: queue.length });
    const published = [];
    for (const [index, row] of queue.entries()) {
      let result;
      try {
        result = await onPublish(row.form);
      } catch (error) {
        result = { success: false, message: error?.message };
      }
      if (result?.success && result.data) published.push(result.data);
      setRows((current) => current.map((item) => (item.rowNumber === row.rowNumber
        ? { ...item, result: result?.success ? 'published' : (result?.message || 'Could not publish this job.') }
        : item)));
      setProgress({ done: index + 1, total: queue.length });
    }
    setIsFinished(true);
    onDone?.(published);
  };

  const publishedCount = (rows || []).filter((row) => row.result === 'published').length;
  const failedCount = (rows || []).filter((row) => row.result && row.result !== 'published').length;

  const surface = isDarkMode ? 'border-[#1b2b3b] bg-[#0d1622]' : 'border-slate-200 bg-white';
  const heading = isDarkMode ? 'text-white' : 'text-slate-900';
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const card = isDarkMode ? 'border-white/10 bg-white/[0.03]' : 'border-slate-200 bg-slate-50';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="presentation">
      <button type="button" aria-label="Close import" onClick={requestClose} className={`fixed inset-0 backdrop-blur-sm ${isDarkMode ? 'bg-[#04080e]/80' : 'bg-slate-900/30'}`} />
      <section role="dialog" aria-modal="true" aria-labelledby="job-import-title"
        className={`relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${surface}`}>
        <header className={`flex shrink-0 items-start justify-between gap-4 border-b p-6 sm:px-8 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
          <div>
            <h2 id="job-import-title" className={`font-serif text-2xl font-bold ${heading}`}>Import jobs</h2>
            <p className={`mt-1 text-sm ${muted}`}>Publish up to {MAX_IMPORT_ROWS} listings at once from a CSV file.</p>
          </div>
          <button type="button" onClick={requestClose} disabled={isImporting} aria-label="Close" className={`rounded-full p-2 disabled:opacity-40 ${isDarkMode ? 'text-slate-400 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'}`}>
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6 sm:px-8">
          <ol className="grid gap-3 sm:grid-cols-2">
            <li className={`rounded-xl border p-4 ${card}`}>
              <p className={`text-xs font-bold uppercase tracking-wider ${muted}`}>Step 1</p>
              <p className={`mt-1 text-sm font-semibold ${heading}`}>Download the template</p>
              <p className={`mt-1 text-xs ${muted}`}>One job per row. Columns marked (required) must be filled in.</p>
              <div className="flex flex-wrap gap-2">
              {[['CSV template', downloadJobImportCsvTemplate]].map(([label, download]) => (
              <button key={label} type="button" onClick={() => downloadTemplate(download)} disabled={isDownloading}
                className={`mt-3 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${isDarkMode ? 'border-white/15 text-slate-200 hover:bg-white/5' : 'border-slate-300 text-slate-700 hover:bg-white'}`}>
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" /></svg>
                {label}
              </button>
              ))}
              </div>
            </li>
            <li className={`rounded-xl border p-4 ${card}`}>
              <p className={`text-xs font-bold uppercase tracking-wider ${muted}`}>Step 2</p>
              <p className={`mt-1 text-sm font-semibold ${heading}`}>Upload your filled-in file</p>
              <p className={`mt-1 truncate text-xs ${muted}`}>{fileName || 'CSV file (.csv), up to 5 MB.'}</p>
              <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" id="job-import-file"
                onChange={(event) => chooseFile(event.target.files?.[0])} disabled={isImporting || isReading} />
              <label htmlFor="job-import-file"
                className={`mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#ea6036] px-3 py-2 text-xs font-bold text-white hover:bg-[#d8552e] ${isImporting || isReading ? 'pointer-events-none opacity-50' : ''}`}>
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M17 8l-5-5-5 5M12 3v12" /></svg>
                {isReading ? 'Reading…' : rows ? 'Choose another file' : 'Choose file'}
              </label>
            </li>
          </ol>

          {fileError && <p role="alert" className={`rounded-xl border px-4 py-3 text-sm ${isDarkMode ? 'border-red-900/50 bg-red-950/20 text-red-300' : 'border-red-200 bg-red-50 text-red-700'}`}>{fileError}</p>}

          {rows && (
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className={`rounded-full px-2.5 py-1 ${isDarkMode ? 'bg-[#4fa784]/15 text-[#75c5a3]' : 'bg-emerald-50 text-emerald-700'}`}>{validRows.length} ready</span>
                {invalidRows.length > 0 && <span className={`rounded-full px-2.5 py-1 ${isDarkMode ? 'bg-red-500/15 text-red-300' : 'bg-red-50 text-red-700'}`}>{invalidRows.length} need fixing</span>}
                {isFinished && <span className={muted}>{publishedCount} published{failedCount ? `, ${failedCount} failed` : ''}</span>}
              </div>
              {invalidRows.length > 0 && !isFinished && (
                <p className={`mb-3 text-xs ${muted}`}>Rows that need fixing are skipped. Correct them in your file and upload the file again, or publish the ready rows now.</p>
              )}
              <div className={`overflow-hidden rounded-xl border ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
                <table className="w-full text-left text-sm">
                  <thead className={isDarkMode ? 'bg-white/5 text-slate-400' : 'bg-slate-50 text-slate-500'}>
                    <tr className="text-[11px] uppercase tracking-wider">
                      <th scope="col" className="w-14 px-3 py-2 font-bold">Row</th>
                      <th scope="col" className="px-3 py-2 font-bold">Job</th>
                      <th scope="col" className="px-3 py-2 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDarkMode ? 'divide-white/5' : 'divide-slate-100'}`}>
                    {rows.map((row) => {
                      const failed = row.message || (row.result && row.result !== 'published');
                      return (
                        <tr key={row.rowNumber} className={failed ? (isDarkMode ? 'bg-red-950/20' : 'bg-red-50/60') : ''}>
                          <td className={`px-3 py-2.5 align-top text-xs ${muted}`}>{row.rowNumber}</td>
                          <td className="px-3 py-2.5 align-top">
                            <p className={`font-semibold ${heading}`}>{row.form.title || <span className="italic text-red-500">Missing title</span>}</p>
                            <p className={`text-xs ${muted}`}>{[row.form.work_type, row.form.employment_type, row.form.location].filter(Boolean).join(' · ')}</p>
                          </td>
                          <td className="px-3 py-2.5 align-top text-xs">
                            {row.message ? <span className="text-red-500">{row.message}</span>
                              : row.result === 'published' ? <span className={isDarkMode ? 'font-semibold text-[#75c5a3]' : 'font-semibold text-emerald-700'}>Published</span>
                                : row.result ? <span className="text-red-500">{row.result}</span>
                                  : <span className={muted}>Ready</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <footer className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-t p-5 sm:px-8 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
          <p aria-live="polite" className={`text-xs ${muted}`}>
            {isImporting ? `Publishing ${progress.done + 1} of ${progress.total}…` : isFinished ? 'Import finished.' : ''}
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={requestClose} disabled={isImporting}
              className={`rounded-xl border px-6 py-2.5 text-sm font-bold transition-colors disabled:opacity-50 ${isDarkMode ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
              {isFinished ? 'Close' : 'Cancel'}
            </button>
            {!isFinished && (
              <button type="button" onClick={publish} disabled={!validRows.length || isImporting || isReading}
                className="rounded-xl bg-[#ea6036] px-6 py-2.5 text-sm font-bold text-white shadow-md transition-all hover:bg-[#d8552e] disabled:cursor-not-allowed disabled:opacity-50">
                {isImporting ? 'Publishing…' : `Publish ${validRows.length || ''} job${validRows.length === 1 ? '' : 's'}`}
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

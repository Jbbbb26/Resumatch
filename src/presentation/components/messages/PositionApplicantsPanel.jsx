import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { PIPELINE_STAGES, availableNextStages, getPipelinePerson } from '../../../data/pipelineStages';
import { ConfirmDialog } from '../ConfirmDialog';
import { CandidateDrawer } from '../pipeline/CandidateDrawer';
import { InterviewDialog } from '../pipeline/InterviewDialog';
import { RejectDialog } from '../pipeline/RejectDialog';
import { useDismissibleMenu } from '../../../hooks/useDismissibleMenu';

export function PositionApplicantsPanel({ job, applications, loading, error, refetch, moveCandidate, updateInterview, saveNotes, onMessage, onBack, isDarkMode }) {
  const [stageFilter, setStageFilter] = useState('all');
  const [selectedApplicationId, setSelectedApplicationId] = useState(null);
  const [interviewRequest, setInterviewRequest] = useState(null);
  const [rejectApplication, setRejectApplication] = useState(null);
  const [pendingId, setPendingId] = useState(null);
  const [menuFor, setMenuFor] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const { toggleRef, menuRef } = useDismissibleMenu(Boolean(menuFor), () => setMenuFor(null));
  const [pendingTransition, setPendingTransition] = useState(null);
  const heading = isDarkMode ? 'text-white' : 'text-slate-900';
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const border = isDarkMode ? 'border-white/10' : 'border-slate-200';
  const card = isDarkMode ? 'border-white/10 bg-[#101924]' : 'border-slate-200 bg-white';
  const jobApplications = useMemo(() => applications.filter((item) => item.job_id === job.id), [applications, job.id]);
  const visibleStages = stageFilter === 'all' ? PIPELINE_STAGES : PIPELINE_STAGES.filter((stage) => stage.id === stageFilter);
  const selectedApplication = jobApplications.find((item) => item.id === selectedApplicationId);

  useEffect(() => {
    if (!menuFor) return undefined;
    const closeOnScroll = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenuFor(null);
    };
    const closeOnResize = () => setMenuFor(null);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('resize', closeOnResize);
    return () => {
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('resize', closeOnResize);
    };
  }, [menuFor, menuRef]);

  const toggleStageMenu = (event, application) => {
    if (menuFor === application.id) { setMenuFor(null); return; }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuHeight = Math.min(availableNextStages(application).length * 30 + 8, window.innerHeight - 16);
    const menuWidth = 144;
    const openAbove = window.innerHeight - rect.bottom - 8 < menuHeight && rect.top - 8 > window.innerHeight - rect.bottom - 8;
    setMenuPosition({
      top: openAbove ? Math.max(8, rect.top - menuHeight - 4) : Math.min(rect.bottom + 4, window.innerHeight - menuHeight - 8),
      left: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)),
      maxHeight: menuHeight,
    });
    setMenuFor(application.id);
  };

  const move = (application, stage) => {
    setMenuFor(null);
    if (!stage || stage === application.stage) return;
    if (stage === 'rejected') { setRejectApplication(application); return; }
    if (stage === 'interview') { setInterviewRequest({ application, isEdit: false }); return; }
    setPendingTransition({ application, stage, details: {} });
  };

  const confirmInterview = async (fields) => {
    if (!interviewRequest) return;
    const { application, isEdit } = interviewRequest;
    if (!isEdit) {
      setInterviewRequest(null);
      setPendingTransition({ application, stage: 'interview', details: fields });
      return true;
    }
    const ok = await updateInterview(application.id, fields);
    if (ok) setInterviewRequest(null);
    return ok;
  };

  const confirmReject = async (details) => {
    if (!rejectApplication) return;
    setPendingTransition({ application: rejectApplication, stage: 'rejected', details });
    setRejectApplication(null);
  };

  const confirmTransition = async () => {
    if (!pendingTransition) return;
    setPendingId(pendingTransition.application.id);
    const ok = await moveCandidate(pendingTransition.application.id, pendingTransition.stage, pendingTransition.details);
    setPendingId(null);
    if (ok) setPendingTransition(null);
  };

  return (
    <div className="min-h-0 overflow-y-auto p-4 sm:p-6">
      <div className={`mb-5 border-b pb-5 ${border}`}>
        <div className="flex items-start gap-3">
          <button type="button" onClick={onBack} aria-label="Back to positions" className={`rounded-lg p-1.5 md:hidden ${muted}`}>
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#ea6036]">Position applicants</p>
            <h2 className={`mt-1 font-serif text-2xl font-bold ${heading}`}>{job.title}</h2>
            <p className={`mt-1 text-sm ${muted}`}>{jobApplications.length} applicant{jobApplications.length === 1 ? '' : 's'}{job.is_archived ? ' · Archived position' : ''}</p>
          </div>
        </div>
        <p className={`mt-3 text-xs ${muted}`}>Select a candidate to review their application or start a private conversation.</p>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-500/30 p-3 text-sm text-red-500">
          {error} <button type="button" onClick={refetch} className="font-bold underline">Retry</button>
        </div>
      )}
      {loading ? <p className={`py-10 text-center text-sm ${muted}`}>Loading applicants…</p> : (
        <>
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter applicants by stage">
            {[{ id: 'all', label: 'All' }, ...PIPELINE_STAGES].map((stage) => {
              const count = stage.id === 'all' ? jobApplications.length : jobApplications.filter((item) => item.stage === stage.id).length;
              const active = stageFilter === stage.id;
              return (
                <button key={stage.id} type="button" onClick={() => setStageFilter(stage.id)} aria-pressed={active}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${active ? 'border-[#ea6036] bg-[#ea6036] text-white' : `${border} ${muted}`}`}>
                  {stage.label} <span className="ml-1 opacity-75">{count}</span>
                </button>
              );
            })}
          </div>

          {jobApplications.length === 0 ? <p className={`py-12 text-center text-sm ${muted}`}>No applicants for this position yet.</p> : (
            <div className="space-y-6">
              {visibleStages.map((stage) => {
                const items = jobApplications.filter((item) => item.stage === stage.id);
                if (!items.length && stageFilter === 'all') return null;
                return (
                  <section key={stage.id} aria-label={`${stage.label} applicants`}>
                    <h3 className={`mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider ${muted}`}>
                      {stage.label} <span className={`rounded-full px-2 py-0.5 ${isDarkMode ? 'bg-white/10' : 'bg-slate-100'}`}>{items.length}</span>
                    </h3>
                    {items.length === 0 ? <p className={`py-8 text-center text-sm ${muted}`}>No applicants in {stage.label.toLowerCase()}.</p> : (
                      <ul className="space-y-2">
                        {items.map((application) => {
                          const person = getPipelinePerson(application);
                          return (
                            <li key={application.id} className={`relative flex flex-wrap items-center gap-3 rounded-xl border p-3 ${card}`}>
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ea6036] text-xs font-bold text-white">{person.initials}</span>
                              <div className="min-w-0 flex-1">
                                <p className={`truncate text-sm font-bold ${heading}`}>{person.name}</p>
                                <p className={`text-xs ${muted}`}>{Math.round(Number(application.match_score || 0))}% match · Applied {new Date(application.applied_at).toLocaleDateString()}</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button type="button" onClick={() => { setMenuFor(null); setSelectedApplicationId(application.id); }} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${border} ${heading}`}>View</button>
                                <button type="button" onClick={() => { setMenuFor(null); onMessage(application.id, job.id); }} className="rounded-lg bg-[#ea6036] px-3 py-1.5 text-xs font-bold text-white">Message</button>
                                {availableNextStages(application).length > 0 && <button type="button" disabled={pendingId === application.id}
                                  ref={menuFor === application.id ? toggleRef : null}
                                  aria-label={`Change ${person.name}'s stage`} aria-expanded={menuFor === application.id}
                                  onClick={(event) => toggleStageMenu(event, application)}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${border} ${heading}`}>⋮</button>}
                              </div>
                              {menuFor === application.id && menuPosition && createPortal(<div ref={menuRef} role="menu" aria-label={`Move ${person.name} to stage`}
                                style={menuPosition}
                                className={`fixed z-[110] min-w-36 overflow-y-auto rounded-xl border p-1 shadow-xl ${isDarkMode ? 'border-white/10 bg-[#0d1622]' : 'border-slate-200 bg-white'}`}>
                                {availableNextStages(application).map((option) => <button key={option.id} type="button" role="menuitem"
                                  onClick={() => move(application, option.id)} className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs font-semibold ${isDarkMode ? 'text-slate-200 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-100'}`}>
                                  {option.label}
                                </button>)}
                              </div>, document.body)}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      {selectedApplication && <CandidateDrawer application={selectedApplication} isDarkMode={isDarkMode}
        onClose={() => setSelectedApplicationId(null)} onSaveNotes={saveNotes}
        onEditInterview={(application) => setInterviewRequest({ application, isEdit: true })}
        messageHref={`/messages?job=${encodeURIComponent(job.id)}&application=${encodeURIComponent(selectedApplication.id)}`} />}
      {interviewRequest && <InterviewDialog candidateName={getPipelinePerson(interviewRequest.application).name}
        initial={interviewRequest.application} isEdit={interviewRequest.isEdit} isDarkMode={isDarkMode}
        onConfirm={confirmInterview} onCancel={() => setInterviewRequest(null)} />}
      {rejectApplication && <RejectDialog candidateName={getPipelinePerson(rejectApplication).name}
        isDarkMode={isDarkMode} onConfirm={confirmReject} onCancel={() => setRejectApplication(null)} />}
      {pendingTransition && <ConfirmDialog title="Confirm stage change"
        message={`Move ${getPipelinePerson(pendingTransition.application).name} to ${PIPELINE_STAGES.find((item) => item.id === pendingTransition.stage)?.label}? This stage change cannot be reversed.`}
        confirmLabel="Confirm move" workingLabel="Moving…" isDarkMode={isDarkMode} isWorking={pendingId === pendingTransition.application.id}
        tone={pendingTransition.stage === 'rejected' ? 'danger' : 'primary'}
        onConfirm={confirmTransition} onCancel={() => setPendingTransition(null)} />}
    </div>
  );
}

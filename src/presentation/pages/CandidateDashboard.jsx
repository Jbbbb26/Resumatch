import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { logoutUser, getCurrentUser, claimAccountRole, accountRole, createPublicProfile } from "../../data/services/authService";
import { TopHeader } from "../components/TopHeader";
import { ShareButton, jobShareUrl } from "../components/ShareButton";
import { FilterModal, DEFAULT_JOB_FILTERS, countActiveFilters, jobMatchesFilters } from "../components/FilterModal";
import { formatSalary } from "../../data/jobOptions";
import { finalMatchScoreOf, RECOMMENDATION_MIN_SCORE, selectStrongRecommendations } from '../../data/recommendations.js';
import { ApplicationsModal } from "../components/ApplicationsModal";
import { JobSkillTags } from '../components/JobSkillTags';
import { ApplicationDetailModal } from "../components/ApplicationDetailModal";
import { ApplicationPipelinePanel } from "../components/ApplicationPipelinePanel";
import { PhLocationSelect } from "../components/PhLocationSelect";
import { ProfileModal } from "../components/ProfileModal";
import { ProfileCompletionMeter } from "../components/ProfileCompletionMeter";
import { profileRowCompletion } from '../../data/profileCompletion';
import { supabase } from "../../../supabaseClient.js";
import { ApplicationFormModal } from "../components/ApplicationFormModal";
import { JobDescription } from "../components/JobDescription";
import { AttachmentList } from "../components/AttachmentList";
import { useApplyToJob } from "../../hooks/useApplyToJob";
import { useJobAttachments } from "../../hooks/useJobAttachments";
import { useTheme } from '../../hooks/useTheme';
import { useJobs, usePagedJobs, fetchMatchAnalyses } from "../../hooks/useJobs";
import { jobTextOnly } from "../../data/services/jobText";
import { MatchAnalysis } from "../components/MatchAnalysis";
import { fetchPublicEmployers } from '../../data/services/publicData.js';

const jobText = (job) => [job.title, job.company_name, jobTextOnly(job.description), jobTextOnly(job.requirements), job.location, job.work_type, job.employment_type].filter(Boolean).join(" ").toLowerCase();

const formatShortDate = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const matchScoreOf = finalMatchScoreOf;

const JOB_SORTS = [
  { value: 'match', label: 'Best match' },
  { value: 'newest', label: 'Newest' },
  { value: 'salary', label: 'Highest salary' },
];
const timeOf = (job) => new Date(job.created_at || 0).getTime() || 0;
const salaryOf = (job) => {
  const value = Number(job.salary_max ?? job.salary_min);
  return job.salary_max == null && job.salary_min == null ? null : (Number.isFinite(value) ? value : null);
};
// Highest first; jobs without a value (no score yet / no salary) go last. Ties: newest first.
const byDescending = (valueOf) => (a, b) => {
  const left = valueOf(a);
  const right = valueOf(b);
  if (left === right) return timeOf(b) - timeOf(a);
  if (left === null) return 1;
  if (right === null) return -1;
  return right - left;
};
const JOB_COMPARATORS = {
  match: byDescending(matchScoreOf),
  newest: (a, b) => timeOf(b) - timeOf(a),
  salary: byDescending(salaryOf),
};

function JobSkeleton({ isDarkMode }) {
  const bar = isDarkMode ? 'bg-white/10' : 'bg-slate-200';
  return (
    <div aria-hidden="true" className={`rounded-2xl border p-5 animate-pulse ${isDarkMode ? 'border-white/10 bg-[#121b27]' : 'border-slate-200 bg-white'}`}>
      <div className={`h-5 w-2/3 rounded ${bar}`} />
      <div className={`mt-3 h-3 w-1/3 rounded ${bar}`} />
      <div className={`mt-7 h-3 w-5/6 rounded ${bar}`} />
      <div className={`mt-2 h-3 w-3/5 rounded ${bar}`} />
      <div className={`mt-6 h-8 w-24 rounded-lg ${bar}`} />
    </div>
  );
}

/* ------------------------------------------------------------------ Left column: JobStreet-inspired job cards */
function JobListItem({ job, isSelected, isApplied, canQuickApply, isSaved, isSaving, onSelect, onQuickApply, onToggleSave, onVisible, logoUrl, isDarkMode }) {
  const cardRef = useRef(null);
  const company = job.company_name || 'Company';
  const initials = company.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
  const score = matchScoreOf(job);
  const isClosed = (job.hiring_status || 'open') === 'closed';
  const briefDetails = jobTextOnly(job.description || job.requirements).replace(/\s+/g, ' ').trim();

  useEffect(() => {
    if (!onVisible || score !== null || job.matchPending || job.matchError) return undefined;
    const card = cardRef.current;
    if (!card) return undefined;
    if (!('IntersectionObserver' in window)) { onVisible(job.id); return undefined; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); onVisible(job.id); }
    }, { rootMargin: '160px' });
    observer.observe(card);
    return () => observer.disconnect();
  }, [job.id, job.matchError, job.matchPending, onVisible, score]);

  const selectedStyle = isDarkMode
    ? 'border-[#ea6036] bg-[#162232] shadow-lg ring-1 ring-[#ea6036]/40'
    : 'border-[#ea6036] bg-white shadow-md ring-1 ring-[#ea6036]/50';
  const idleStyle = isDarkMode
    ? 'border-white/10 bg-[#121b27] hover:border-white/30'
    : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm';
  const chip = isDarkMode ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600';

  return (
    <article ref={cardRef} className={`group relative flex flex-col overflow-hidden rounded-2xl border transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-xl hover:shadow-[#1B2A5C]/10 hover:ring-1 hover:ring-[#ea6036]/35 motion-reduce:transform-none ${isSelected ? selectedStyle : idleStyle}`}>
      <button
        type="button"
        onClick={() => onSelect(job.id)}
        aria-current={isSelected ? 'true' : undefined}
        aria-label={`View details for ${job.title} at ${company}`}
        className="block w-full p-4 pb-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea6036] sm:p-5 sm:pb-2"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className={`line-clamp-2 text-base font-bold leading-snug ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{job.title}</h3>
            <p className={`mt-1 truncate text-sm ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>{company}</p>
            {score !== null && (
              <span className={`mt-2 inline-flex rounded-md px-2 py-1 text-[11px] font-semibold ${isDarkMode ? 'bg-[#4fa784]/15 text-[#75c5a3]' : 'bg-emerald-50 text-emerald-700'}`}>
                {score}% match
              </span>
            )}
            {score === null && job.matchPending && (
              <span className={`mt-2 inline-flex rounded-md px-2 py-1 text-[11px] font-semibold ${isDarkMode ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                Calculating match…
              </span>
            )}
            {score === null && job.matchError && !job.matchPending && (
              <span className={`mt-2 inline-flex rounded-md px-2 py-1 text-[11px] font-semibold ${isDarkMode ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                Match unavailable
              </span>
            )}
          </div>

          {/* Real company logo when available, company initials as a fallback. */}
          <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border ${isDarkMode ? 'border-white/10 bg-white/10 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            <span className="text-base font-bold" aria-hidden="true">{initials}</span>
            {logoUrl && (
              <img
                src={logoUrl}
                alt={`${company} logo`}
                loading="lazy"
                className="absolute inset-0 h-full w-full bg-white object-contain p-1"
                onError={(event) => { event.currentTarget.style.display = 'none'; }}
              />
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {job.employment_type && <span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${chip}`}>{job.employment_type}</span>}
          {job.work_type && <span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${chip}`}>{job.work_type}</span>}
          {job.experience_level && <span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${chip}`}>{job.experience_level}</span>}
          {formatSalary(job) && <span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${isDarkMode ? 'bg-[#3c8eec]/15 text-[#8bbcf5]' : 'bg-blue-50 text-blue-700'}`}>{formatSalary(job)}</span>}
          {isClosed && <span className="rounded-md bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-600">Not hiring</span>}
          {isSaved && <span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${isDarkMode ? 'bg-[#ea6036]/20 text-[#ff8a5c]' : 'bg-orange-50 text-[#ea6036]'}`}>Saved</span>}
        </div>

        <p className={`mt-3 flex items-start gap-1.5 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          <svg className="mt-0.5 h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
          <span>{job.location || 'Location not specified'}</span>
        </p>

        <p className={`mt-3 line-clamp-3 break-words text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
          {briefDetails || 'No description provided.'}
        </p>

        {job.created_at && (
          <p className={`mt-3 text-[11px] ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Posted {formatShortDate(job.created_at)}
          </p>
        )}
      </button>

      {/* Separate buttons so sharing or saving doesn't open the job details. */}
      <div className="flex items-center gap-1 px-3 pb-3 sm:px-5 sm:pb-4">
        {isApplied && (
          <span className="mr-auto rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">Applied</span>
        )}
        {canQuickApply && (
          <button type="button" onClick={() => onQuickApply(job.id)}
            className="mr-auto rounded-xl bg-[#ea6036] px-3 py-2 text-xs font-bold text-white hover:bg-[#d8552e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]">
            Quick apply
          </button>
        )}
        <div className="ml-auto">
          <ShareButton variant="icon" url={jobShareUrl(job.id)} title={`${job.title} at ${job.company_name}`}
            text={`Check out this job on ResuMatch: ${job.title} at ${job.company_name}`} isDarkMode={isDarkMode} />
        </div>
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onToggleSave(job)}
          aria-label={isSaved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`}
          aria-pressed={isSaved}
          title={isSaved ? 'Remove from saved jobs' : 'Save job'}
          className={`rounded-xl p-2.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ea6036] disabled:cursor-wait disabled:opacity-50 ${isSaved ? 'text-[#ea6036]' : isDarkMode ? 'text-slate-300 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'}`}
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill={isSaved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-4-6 4V4.75Z" />
          </svg>
        </button>
      </div>
    </article>
  );
}

/* Saved jobs appear in a compact right-hand column, like the supplied JobStreet reference. */
function SavedJobCard({ saved, job, company, logoUrl, isDarkMode, isSaving, onOpen, onRemove }) {
  const title = job.title || 'Job listing';
  const initials = (company || 'Company').split(/\s+/).filter(Boolean).slice(0, 2)
    .map((word) => word[0]).join('').toUpperCase() || '?';

  return (
    <article className={`group relative rounded-2xl border transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-xl hover:shadow-[#1B2A5C]/10 hover:ring-1 hover:ring-[#ea6036]/35 motion-reduce:transform-none ${isDarkMode
      ? 'border-white/10 bg-[#121b27] hover:border-white/25'
      : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'}`}>
      <button type="button" onClick={() => onOpen(saved.job_posting_id)}
        className="block w-full rounded-2xl px-5 pb-14 pt-5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]"
        aria-label={`View ${title} at ${company}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h3 className={`line-clamp-3 text-base font-bold leading-snug ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
              {title}
            </h3>
            <p className={`mt-1 text-sm ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>{company}</p>
          </div>
          <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border ${isDarkMode
            ? 'border-white/10 bg-white/10 text-white'
            : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
            <span className="text-sm font-bold">{initials}</span>
            {logoUrl && <img src={logoUrl} alt={`${company} logo`} loading="lazy"
              className="absolute inset-0 h-full w-full bg-white object-contain p-1"
              onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
          </div>
        </div>
        <p className={`mt-2 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          {job.location || 'Location not specified'}{job.work_type ? ` (${job.work_type})` : ''}
        </p>
        {job.employment_type && (
          <p className={`mt-1 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{job.employment_type}</p>
        )}
        {job.created_at && (
          <p className={`mt-3 text-[11px] ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
            Posted {formatShortDate(job.created_at)}
          </p>
        )}
      </button>
      <button type="button" onClick={() => onRemove(job)} disabled={isSaving}
        aria-label={`Remove ${title} from saved jobs`} title="Remove from saved jobs"
        className="absolute bottom-3 right-3 rounded-xl p-2.5 text-[#ea6036] transition-colors hover:bg-[#ea6036]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ea6036] disabled:opacity-50">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-4-6 4V4.75Z" />
        </svg>
      </button>
    </article>
  );
}

/* JobStreet-inspired detail modal. Uses real job fields and existing application workflow. */
function JobDetailsModal({ job, profile, userId, application, isDarkMode, logoUrl, companyInfo, isSaved, isSaving,
  savedError, onToggleSave, onClose, onApplied, onApplySuccess, onEditProfile, onViewApplication, startWithApply = false, isAnalysing = false }) {
  const closeButtonRef = useRef(null);
  const [isApplicationOpen, setApplicationOpen] = useState(startWithApply);
  const [submittedApplication, setSubmittedApplication] = useState(null);
  const company = job.company_name || 'Company name not provided';
  const initials = company.split(/\s+/).filter(Boolean).slice(0, 2).map((name) => name[0]).join('').toUpperCase();
  const match = matchScoreOf(job);
  const hiringOpen = (job.hiring_status || 'open') === 'open' && !job.is_archived;

  // Use the same 30-day rejected-application cooldown as JobCard.
  const priorApplication = submittedApplication || application;
  let applyState = 'new';
  let reapplyOn = null;
  if (priorApplication) {
    if (priorApplication.status === 'Withdrawn') {
      applyState = 'reapply'; // withdrawing has no cooldown
    } else if (priorApplication.status === 'Rejected') {
      const rejectedAt = new Date(priorApplication.statusUpdatedAt || priorApplication.appliedAt);
      reapplyOn = new Date(rejectedAt.getTime() + 30 * 86400000);
      applyState = Date.now() >= reapplyOn.getTime() ? 'reapply' : 'cooldown';
    } else {
      applyState = 'applied';
    }
  }
  const canApply = hiringOpen && ['new', 'reapply'].includes(applyState);
  const applyLabel = !hiringOpen ? 'Not hiring'
    : applyState === 'applied' ? (priorApplication?.status === 'Hired' ? 'Hired' : 'Applied')
    : applyState === 'cooldown' ? `Re-apply ${formatShortDate(reapplyOn)}`
    : applyState === 'reapply' ? 'Re-apply' : 'Quick apply';

  const { apply, isSubmitting, error: applyError } = useApplyToJob({
    job,
    userId,
    onSuccess: async (data) => {
      setSubmittedApplication({
        status: 'Applied',
        appliedAt: data?.applied_at || new Date().toISOString(),
        statusUpdatedAt: data?.status_updated_at || new Date().toISOString(),
      });
      setApplicationOpen(false);
      onApplySuccess?.();
      await onApplied?.();
    },
  });
  const { attachments, isLoading: attachmentsLoading, error: attachmentsError, getDownloadUrl } =
    useJobAttachments(job.id, userId, true);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    const handleKeys = (event) => {
      // The application form has its own Escape handling and confirmation.
      if (isApplicationOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab') return;
      const dialog = closeButtonRef.current?.closest('[role="dialog"]');
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter((element) => element.getClientRects().length);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', handleKeys);
    return () => document.removeEventListener('keydown', handleKeys);
  }, [isApplicationOpen, onClose]);

  const downloadAttachment = async (attachment) => {
    // Open a tab synchronously to avoid popup blockers after signed URL retrieval.
    const downloadWindow = window.open('about:blank', '_blank');
    const url = await getDownloadUrl(attachment.file_path);
    if (!url) { downloadWindow?.close(); return false; }
    if (!downloadWindow) return false;
    downloadWindow.opener = null;
    downloadWindow.location = url;
    return true;
  };

  const text = isDarkMode ? 'text-slate-200' : 'text-[#16202A]';
  const muted = isDarkMode ? 'text-slate-400' : 'text-[#596779]';
  const heading = isDarkMode ? 'text-white' : 'text-[#1B2A5C]';
  const chip = isDarkMode ? 'bg-white/10 text-slate-200' : 'bg-[#EEF1F7] text-[#273247]';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-5"
      aria-label="Job details overlay">
      <button type="button" aria-label="Close job details" onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-[#2B3342]/80 backdrop-blur-[3px]" />
      <div role="dialog" aria-modal="true" aria-labelledby="candidate-job-modal-title"
        className={`relative flex max-h-[calc(100dvh-1rem)] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl border shadow-2xl sm:max-h-[calc(100dvh-2.5rem)] sm:rounded-3xl ${isDarkMode ? 'border-white/10 bg-[#101a28]' : 'border-[#E3E7EE] bg-white'}`}>
        {/* Header: same fixed action-bar layout as the supplied HTML template. */}
        <div className={`flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3 sm:gap-3 sm:px-6 sm:py-4 ${isDarkMode ? 'border-white/10' : 'border-[#E3E7EE]'}`}>
          <div className="min-w-0 flex-1 basis-[140px]">
            <p className={`truncate text-sm font-bold sm:text-base ${heading}`}>{job.title}</p>
            <p className={`truncate text-xs sm:text-sm ${muted}`}>{company}</p>
          </div>
          <button type="button" onClick={() => onToggleSave(job)} disabled={isSaving} aria-pressed={isSaved} aria-busy={isSaving}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold disabled:opacity-60 sm:min-h-11 sm:px-4 sm:text-sm ${isDarkMode ? 'border-white/20 text-white hover:bg-white/10' : 'border-[#1B2A5C] text-[#1B2A5C] hover:bg-slate-50'}`}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill={isSaved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-4-6 4V4.75Z" /></svg>
            {isSaved ? 'Saved' : 'Save'}
            {isSaving && <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
          </button>
          <ShareButton url={jobShareUrl(job.id)} title={`${job.title} at ${company}`} text={`Check out this job on ResuMatch: ${job.title} at ${company}`}
            isDarkMode={isDarkMode}
            className={`min-h-10 rounded-xl border px-3 text-xs font-bold sm:min-h-11 sm:px-4 sm:text-sm ${isDarkMode ? 'border-white/20 text-white hover:bg-white/10' : 'border-[#1B2A5C] text-[#1B2A5C] hover:bg-slate-50'}`} />
          <button type="button" onClick={() => setApplicationOpen(true)} disabled={!canApply || isSubmitting}
            className="min-h-10 rounded-xl bg-[#C2410C] px-3 text-xs font-bold text-white hover:bg-[#a9360b] disabled:cursor-not-allowed disabled:bg-slate-400 sm:min-h-11 sm:px-5 sm:text-sm">
            {isSubmitting ? 'Submitting…' : applyLabel}
          </button>
          {application?.id && ['applied', 'cooldown'].includes(applyState) && onViewApplication && (
            <button type="button" onClick={() => onViewApplication(application.id)}
              className={`min-h-10 rounded-xl px-2 text-xs font-bold underline-offset-2 hover:underline sm:min-h-11 sm:text-sm ${isDarkMode ? 'text-slate-200' : 'text-[#1B2A5C]'}`}>
              {applyState === 'applied' ? 'View / withdraw' : 'View application'}
            </button>
          )}
          <button ref={closeButtonRef} type="button" aria-label="Close job details" onClick={onClose}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full sm:h-11 sm:w-11 ${isDarkMode ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-[#EEF1F7] text-[#16202A] hover:bg-slate-200'}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {savedError && <p role="alert" className="shrink-0 px-4 py-2 text-sm text-red-500 sm:px-6">Could not update saved job: {savedError}</p>}

        <div className={`min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain px-5 py-6 sm:space-y-8 sm:px-10 sm:py-8 ${text}`}>
          {/* Job title, employer logo and metadata */}
          <section className="space-y-4">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border text-lg font-bold ${isDarkMode ? 'border-white/10 bg-white/10 text-white' : 'border-[#E3E7EE] bg-[#E6F4F3] text-[#0E6F6B]'}`}>
                {initials || '?'}
                {logoUrl && <img src={logoUrl} alt={`${company} logo`} className="absolute inset-0 h-full w-full bg-white object-contain p-1" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
              </div>
              <div className={`min-w-0 text-sm ${muted}`}>
                <p className="font-semibold">{company}</p>
                {job.created_at && <p>Posted {formatShortDate(job.created_at)}</p>}
              </div>
            </div>
            <h2 id="candidate-job-modal-title" className={`text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl ${heading}`}>{job.title}</h2>
            <div className="flex flex-wrap gap-2 text-xs font-semibold sm:text-sm">
              {job.location && <span className={`rounded-full px-3.5 py-2 ${chip}`}>{job.location}</span>}
              {job.work_type && <span className={`rounded-full px-3.5 py-2 ${chip}`}>{job.work_type}</span>}
              {job.employment_type && <span className={`rounded-full px-3.5 py-2 ${chip}`}>{job.employment_type}</span>}
              {job.experience_level && <span className={`rounded-full px-3.5 py-2 ${chip}`}>{job.experience_level}</span>}
              {job.job_category && <span className={`rounded-full px-3.5 py-2 ${chip}`}>{job.job_category}</span>}
              {formatSalary(job) && <span className={`rounded-full px-3.5 py-2 ${isDarkMode ? 'bg-[#3c8eec]/15 text-[#8bbcf5]' : 'bg-blue-50 text-blue-700'}`}>{formatSalary(job)}</span>}
              <span className={`rounded-full px-3.5 py-2 ${hiringOpen ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>
                {hiringOpen ? 'Open for applications' : 'Not hiring'}
              </span>
            </div>
          </section>

          <section className={`rounded-2xl border p-5 sm:p-6 ${isDarkMode ? 'border-white/10 bg-[#142234]' : 'border-[#E3E7EE] bg-white'}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className={`text-lg font-bold ${heading}`}>How you match</h3>
                <p className={`mt-1 text-sm ${muted}`}>Based on your skills, experience and education compared with this job's requirements.</p>
              </div>
              <div className={`rounded-xl border px-4 py-2 text-center ${isDarkMode ? 'border-emerald-800 bg-emerald-950/30' : 'border-emerald-200 bg-emerald-50'}`}>
                <div className="text-xl font-extrabold text-[#4fa784]">{match === null ? (isAnalysing ? '…' : '—') : `${match}%`}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#4fa784]">Match score</div>
              </div>
            </div>
            <MatchAnalysis job={job} profile={profile} isDarkMode={isDarkMode} isLoading={isAnalysing}
              className={`mt-5 border-t pt-5 ${isDarkMode ? 'border-white/10' : 'border-[#E3E7EE]'}`} />
          </section>

          {job.description && (
            <section className="space-y-3">
              <h3 className={`text-xl font-bold ${heading}`}>Job description</h3>
              <JobDescription text={job.description} label="" collapsed={false} isDarkMode={isDarkMode} />
            </section>
          )}
          {job.requirements && (
            <section className="space-y-3">
              <h3 className={`text-xl font-bold ${heading}`}>Requirements</h3>
              <JobDescription text={job.requirements} label="" collapsed={false} isDarkMode={isDarkMode} />
            </section>
          )}
          <JobSkillTags job={job} isDarkMode={isDarkMode} />
          <AttachmentList attachments={attachments} isLoading={attachmentsLoading} error={attachmentsError}
            isDarkMode={isDarkMode} onDownload={downloadAttachment} />

          {/* Company summary matches the supplied navy reference, with real employer data only. */}
          <section className="space-y-4 rounded-2xl bg-[#1B2A5C] p-6 text-white sm:p-7">
            <p className="text-xs font-bold uppercase tracking-[0.13em] text-[#BFC8E6]">Company profile</p>
            <h3 className="text-xl font-bold sm:text-2xl">{company}</h3>
            {(companyInfo?.industry || companyInfo?.size || companyInfo?.company_size || companyInfo?.location) && (
              <p className="text-sm leading-relaxed text-[#D5DBEF]">
                {[companyInfo?.industry, companyInfo?.size || companyInfo?.company_size, companyInfo?.location].filter(Boolean).join(' · ')}
              </p>
            )}
            {(companyInfo?.description || companyInfo?.about) && (
              <p className="line-clamp-4 text-sm leading-7 text-white/95 sm:text-base">
                {companyInfo.description || companyInfo.about}
              </p>
            )}
            {job.recruiter_id && (
              <Link
                to={`/companies/${encodeURIComponent(job.recruiter_id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white px-5 py-2.5 text-sm font-bold text-white transition-all duration-200 hover:bg-white hover:text-[#1B2A5C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                More about this company
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
              </Link>
            )}
          </section>
          {applyError && <p role="alert" className="text-sm text-red-500">{applyError}</p>}
        </div>
      </div>
      {isApplicationOpen && (
        <ApplicationFormModal job={job} isDarkMode={isDarkMode}
          isSubmitting={isSubmitting} submitError={applyError} onSubmit={apply}
          onClose={() => setApplicationOpen(false)}
          onEditProfile={() => { setApplicationOpen(false); onClose(); onEditProfile?.(); }} />
      )}
    </div>
  );
}

export default function CandidateDashboard() {
  const navigate = useNavigate();
  const [isDarkMode, setIsDarkMode] = useTheme();
  const [isFilterModalOpen, setFilterModalOpen] = useState(false);
  const [isProfileModalOpen, setProfileModalOpen] = useState(false);
  const [profileSection, setProfileSection] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const completion = useMemo(() => (profile ? profileRowCompletion(profile) : null), [profile]);
  const [savedJobs, setSavedJobs] = useState([]);
  const [savingJobIds, setSavingJobIds] = useState([]);
  const savingJobIdsRef = useRef(new Set());
  const savedJobsTouchedRef = useRef(new Set());
  const [companyLogos, setCompanyLogos] = useState({});
  const [companyNames, setCompanyNames] = useState({});
  const [companyDetails, setCompanyDetails] = useState({});
  const [showAllSaved, setShowAllSaved] = useState(false);
  const [externalSelectedJob, setExternalSelectedJob] = useState(null);
  const [titleQuery, setTitleQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [searchTerms, setSearchTerms] = useState({ title: '', location: '' });
  const [jobView, setJobView] = useState('recommended'); // 'recommended' | 'all'
  const [jobSort, setJobSort] = useState('match'); // see JOB_SORTS
  const [jobFilters, setJobFilters] = useState(DEFAULT_JOB_FILTERS);
  const activeFilterCount = countActiveFilters(jobFilters);
  const [isLoading, setIsLoading] = useState(true);
  const [savedError, setSavedError] = useState('');
  const [applications, setApplications] = useState([]);
  const [applicationIndex, setApplicationIndex] = useState({});
  const checkedJobIdsRef = useRef(new Set());
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsLoadingMore, setApplicationsLoadingMore] = useState(false);
  const [hasMoreApplications, setHasMoreApplications] = useState(false);
  const [hasLoadedApplications, setHasLoadedApplications] = useState(false);
  const [applicationsError, setApplicationsError] = useState('');
  const applicationsRequestRef = useRef(null);
  const applicationsRequestIdRef = useRef(0);
  const [isApplicationsOpen, setApplicationsOpen] = useState(false);
  const [successToast, setSuccessToast] = useState('');
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [quickApplyJobId, setQuickApplyJobId] = useState(null);
  const previousFocusRef = useRef(null);
  useEffect(() => {
    // The visible list narrows instantly as the user types (see filteredJobs);
    // the server search follows after a short pause in typing.
    const timer = window.setTimeout(() => setSearchTerms({ title: titleQuery, location: locationQuery }), 120);
    return () => window.clearTimeout(timer);
  }, [titleQuery, locationQuery]);
  const { jobs: recommendationPool, setJobs: setRecommendationPool, isLoading: recommendationsBaseLoading,
    isMatching: recommendationsLoading,
    error: recommendationLoadError, matchingError: recommendationsError, refetch: reloadRecommendations } = useJobs(user?.id, Boolean(user?.id));
  const { jobs: allJobs, setJobs: setAllJobs, isLoading: allJobsLoading, isLoadingMore: loadingMoreJobs,
    hasMore: hasMoreJobs, error: allJobsError, loadMore: loadMoreJobs, refetch: reloadAllJobs,
    requestMatch: requestPagedMatch } = usePagedJobs(Boolean(user?.id), {
    candidateId: user?.id, keyword: searchTerms.title, location: searchTerms.location, filters: jobFilters, sort: jobSort,
  });
  const jobs = useMemo(() => [...new Map([...allJobs, ...recommendationPool].map((job) => [job.id, job])).values()], [allJobs, recommendationPool]);
  const visibleJobIds = jobs.map((job) => job.id).sort().join(',');
  useEffect(() => { checkedJobIdsRef.current.clear(); setApplicationIndex({}); }, [user?.id]);
  useEffect(() => {
    if (!user?.id || !visibleJobIds) return undefined;
    const newIds = visibleJobIds.split(',').filter((id) => !checkedJobIdsRef.current.has(id));
    if (!newIds.length) return undefined;
    newIds.forEach((id) => checkedJobIdsRef.current.add(id));
    let active = true;
    supabase.from('applications').select('id,job_id,status,applied_at,status_updated_at')
      .eq('candidate_id', user.id).in('job_id', newIds)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { newIds.forEach((id) => checkedJobIdsRef.current.delete(id)); return; }
        setApplicationIndex((current) => ({ ...current, ...Object.fromEntries((data || []).map((app) => [app.job_id, {
          id: app.id, jobId: app.job_id, status: app.status,
          appliedAt: app.applied_at, statusUpdatedAt: app.status_updated_at,
        }])) }));
      });
    return () => { active = false; };
  }, [user?.id, visibleJobIds]);
  const setJobs = useCallback((update) => {
    setAllJobs(update);
    setRecommendationPool(update);
  }, [setAllJobs, setRecommendationPool]);
  const jobsLoading = jobView === 'all' ? allJobsLoading : recommendationsBaseLoading;
  const jobsError = jobView === 'all' ? allJobsError : recommendationLoadError;
  const reloadJobs = jobView === 'all' ? reloadAllJobs : reloadRecommendations;
  const [analysingJobId, setAnalysingJobId] = useState(null);
  const analysisInFlightRef = useRef(new Set());
  const [detailApplicationId, setDetailApplicationId] = useState(null);

  // Other pages link here with ?application=<id> to open that application's details.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const applicationId = params.get('application');
    if (!applicationId) return;
    setDetailApplicationId(applicationId);
    params.delete('application');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
  }, []);

  useEffect(() => {
    if (window.location.hash !== '#edit-profile') return;
    setProfileModalOpen(true);
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, []);

  // Candidate application history (title, company, date applied, status).
  const loadApplications = (userId, { force = false, offset = 0 } = {}) => {
    if (!force && applicationsRequestRef.current) return applicationsRequestRef.current;
    const requestId = ++applicationsRequestIdRef.current;
    const request = (async () => {
      if (offset) setApplicationsLoadingMore(true);
      else setApplicationsLoading(true);
      setApplicationsError('');
      try {
        const { data, error } = await supabase
          .from('applications')
          .select('id,job_id,status,applied_at,status_updated_at,match_score,job_postings(id,title,recruiter_id)')
          .eq('candidate_id', userId)
          .order('applied_at', { ascending: false })
          .range(offset, offset + 19);
        if (error) throw error;
        if (requestId !== applicationsRequestIdRef.current) return;

        const rows = data || [];
        setHasMoreApplications(rows.length === 20);
        const page = rows.map((application) => ({
          id: application.id,
          jobId: application.job_id,
          recruiterId: application.job_postings?.recruiter_id,
          statusUpdatedAt: application.status_updated_at,
          jobTitle: application.job_postings?.title || 'Position no longer available',
          jobRemoved: !application.job_postings,
          company: '—',
          appliedAt: application.applied_at,
          status: application.status || 'Applied',
          matchScore: application.match_score,
        }));
        setApplications((current) => offset ? [...current, ...page.filter((item) => !current.some((old) => old.id === item.id))] : page);
        setHasLoadedApplications(true);
        setApplicationsLoading(false);

        // Names and current scores enrich the visible rows; neither delays the modal.
        const recruiterIds = [...new Set(rows.map((a) => a.job_postings?.recruiter_id).filter(Boolean))];
        const jobIds = [...new Set(rows.map((a) => a.job_id).filter(Boolean))];
        try {
          const [employersResult, analysesResult] = await Promise.all([
            recruiterIds.length
              ? fetchPublicEmployers(recruiterIds)
              : Promise.resolve([]),
            jobIds.length
              ? supabase.from('job_match_analysis').select('job_id,score').eq('candidate_id', userId).in('job_id', jobIds)
              : Promise.resolve({ data: [] }),
          ]);
          if (requestId !== applicationsRequestIdRef.current) return;
          const companies = Object.fromEntries(employersResult.map((employer) => [employer.id, employer.companyName]));
          const scores = Object.fromEntries((analysesResult.data || []).map((analysis) => [analysis.job_id, analysis.score]));
          setApplications((current) => current.map((application) => ({
            ...application,
            company: companies[application.recruiterId] || application.company,
            matchScore: scores[application.jobId] ?? application.matchScore,
          })));
        } catch (enrichmentError) {
          console.warn('Could not load application company names or scores:', enrichmentError);
        }
      } catch (err) {
        console.error('Applications Error:', err);
        if (requestId === applicationsRequestIdRef.current) setApplicationsError(err.message || 'Unable to load applications.');
      } finally {
        if (requestId === applicationsRequestIdRef.current) { setApplicationsLoading(false); setApplicationsLoadingMore(false); }
      }
    })();
    applicationsRequestRef.current = request;
    request.finally(() => {
      if (applicationsRequestRef.current === request) applicationsRequestRef.current = null;
    });
    return request;
  };

  useEffect(() => {
    const loadUser = async () => {
      try {
        const response = await getCurrentUser();

        if (response.success && response.data) {
          const metadata = response.data.user_metadata || {};
          let role = accountRole(response.data);
          const authIntent = sessionStorage.getItem('authIntent');
          const intendedRole = sessionStorage.getItem('intendedRole');

          if (authIntent === 'signup') {
            if (role) {
              await logoutUser();
              sessionStorage.removeItem('authIntent');
              sessionStorage.removeItem('intendedRole');
              navigate('/signup', {
                state: { error: 'This Google account is already registered. Please Sign In.' }
              });
              return;
            } else {
              const claimed = await claimAccountRole(intendedRole);
              sessionStorage.removeItem('authIntent');
              sessionStorage.removeItem('intendedRole');
              if (!claimed.success) {
                await logoutUser();
                navigate('/signup', { state: { error: claimed.message } });
                return;
              }
              role = intendedRole;
            }
          }

          if (role !== 'job_seeker') {
            if (role === 'recruiter') navigate('/recruiter-dashboard');
            else navigate('/login');
            return;
          }

          const rawName = metadata.full_name || response.data.email?.split('@')[0] || "Candidate";
          const cleanName = rawName.trim();
          const nameParts = cleanName.split(/\s+/);

          const initials = nameParts.length > 1
            ? `${nameParts[0][0] || ''}${nameParts[nameParts.length - 1][0] || ''}`.toUpperCase()
            : cleanName.substring(0, 2).toUpperCase();

          setUser({
            id: response.data.id,
            name: cleanName,
            email: response.data.email,
            initials: initials
          });
          setIsLoading(false);
          loadApplications(response.data.id);
          supabase.from('saved_jobs')
            .select('id,job_posting_id,created_at,job_postings(id,recruiter_id,title,location,work_type,employment_type,status,hiring_status,is_archived,created_at)')
            .eq('candidate_id', response.data.id)
            .then(({ data: savedData, error: savedLoadError }) => {
              if (savedLoadError) {
                console.error('Saved jobs load error:', savedLoadError);
                return;
              }
              setSavedJobs((current) => [
                ...current.filter((saved) => savedJobsTouchedRef.current.has(saved.job_posting_id)),
                ...(savedData || []).filter((saved) => !savedJobsTouchedRef.current.has(saved.job_posting_id)),
              ]);
            })
            .catch((savedLoadError) => console.error('Saved jobs load error:', savedLoadError));

          // Make sure a candidate_profiles row with first/last name exists, so recruiters
          // see the real name on applications instead of "Unknown".
          await createPublicProfile(response.data.id, response.data.email, 'job_seeker', metadata.full_name || metadata.name || '');

          const { data: candidateProfile, error: profileError } = await supabase
            .from('candidate_profiles')
            .select('*')
            .eq('id', response.data.id)
            .maybeSingle();
          if (profileError) throw profileError;
          setProfile(candidateProfile);

        } else {
          navigate('/login');
        }
      } catch (error) {
        console.error("Dashboard Load Error:", error);
        navigate('/login');
      } finally {
        setIsLoading(false);
      }
    };

    loadUser();
  }, [navigate]);

  // Keep the application status panel current when a recruiter moves an application.
  const loadApplicationsRef = useRef(loadApplications);
  loadApplicationsRef.current = loadApplications;
  useEffect(() => {
    if (!user?.id) return undefined;
    let timer = null;
    const channel = supabase
      .channel(`candidate-applications-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'applications', filter: `candidate_id=eq.${user.id}` }, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => loadApplicationsRef.current(user.id, { force: true }), 400);
      })
      .subscribe();
    return () => { window.clearTimeout(timer); supabase.removeChannel(channel); };
  }, [user?.id]);

  // Fetch optional employer logo URLs without requiring a specific logo column.
  // Employers without logos continue to display company initials.
  useEffect(() => {
    const recruiterIds = [...new Set([
      ...jobs.map((job) => job.recruiter_id),
      ...savedJobs.map((saved) => saved.job_postings?.recruiter_id),
    ].filter(Boolean))];
    if (!recruiterIds.length) {
      setCompanyLogos({});
      setCompanyNames({});
      setCompanyDetails({});
      return;
    }
    let active = true;
    const loadCompanyLogos = async () => {
      let data;
      try { data = await fetchPublicEmployers(recruiterIds); }
      catch (error) { console.error('Could not load public company details:', error); return; }
      if (!active) return;
      const logos = Object.fromEntries(data.map((company) => [
        company.id,
        company.logo_url || company.company_logo_url || company.companyLogo || company.logoUrl || company.logo || null,
      ]));
      setCompanyLogos(logos);
      setCompanyNames(Object.fromEntries(data.map((company) => [company.id, company.companyName || 'Company name not provided'])));
      setCompanyDetails(Object.fromEntries(data.map((company) => [company.id, company])));
    };
    loadCompanyLogos();
    return () => { active = false; };
  }, [jobs, savedJobs]);

  const toggleSavedJob = async (job) => {
    if (!user?.id || savingJobIdsRef.current.has(job.id)) return;
    savingJobIdsRef.current.add(job.id);
    savedJobsTouchedRef.current.add(job.id);
    setSavingJobIds((current) => [...current, job.id]);
    setSavedError('');
    const existing = savedJobs.find((saved) => saved.job_posting_id === job.id);
    const pendingId = `pending:${job.id}`;
    if (existing) {
      setSavedJobs((current) => current.filter((saved) => saved.job_posting_id !== job.id));
    } else {
      setSavedJobs((current) => [{
        id: pendingId,
        job_posting_id: job.id,
        created_at: new Date().toISOString(),
        job_postings: job,
      }, ...current.filter((saved) => saved.job_posting_id !== job.id)]);
    }
    try {
      if (existing) {
        const { error } = await supabase.from('saved_jobs')
          .delete().eq('id', existing.id).eq('candidate_id', user.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('saved_jobs')
          .insert([{ candidate_id: user.id, job_posting_id: job.id }])
          .select('id,job_posting_id,created_at')
          .single();
        if (error) throw error;
        setSavedJobs((current) => current.map((saved) => saved.id === pendingId ? { ...saved, ...data } : saved));
      }
    } catch (error) {
      if (!existing && error.code === '23505') {
        const { data: alreadySaved } = await supabase.from('saved_jobs')
          .select('id,job_posting_id,created_at')
          .eq('candidate_id', user.id)
          .eq('job_posting_id', job.id)
          .maybeSingle();
        if (alreadySaved) {
          setSavedJobs((current) => current.map((saved) => saved.id === pendingId ? { ...saved, ...alreadySaved } : saved));
          return;
        }
      }
      if (existing) {
        setSavedJobs((current) => current.some((saved) => saved.job_posting_id === job.id) ? current : [existing, ...current]);
      } else {
        setSavedJobs((current) => current.filter((saved) => saved.id !== pendingId));
      }
      setSavedError(error.message || 'Unable to update saved jobs.');
    } finally {
      savingJobIdsRef.current.delete(job.id);
      setSavingJobIds((current) => current.filter((id) => id !== job.id));
    }
  };

  const handleLogout = async () => {
    const result = await logoutUser();
    if (result.success) navigate("/login");
  };

  // A vector search supplies candidates; the final 85/15 score decides which are strong matches.
  const recommendedJobs = useMemo(() => recommendationPool.filter((job) =>
    matchScoreOf(job) !== null &&
    matchScoreOf(job) >= RECOMMENDATION_MIN_SCORE
  ), [recommendationPool]);

  const filteredJobs = useMemo(() => {
    const titleSearch = titleQuery.trim().toLowerCase();
    const locationSearch = locationQuery.trim().toLowerCase();
    const source = jobView === 'recommended' ? recommendedJobs : allJobs;
    return source.filter((job) =>
      (!titleSearch || jobText(job).includes(titleSearch)) &&
      (!locationSearch || [job.location, job.work_type].filter(Boolean).join(' ').toLowerCase().includes(locationSearch)) &&
      jobMatchesFilters(job, jobFilters)
    );
  }, [allJobs, recommendedJobs, jobView, titleQuery, locationQuery, jobFilters]);
  const sortedJobs = useMemo(
    () => (jobView === 'recommended' ? selectStrongRecommendations(filteredJobs) : [...filteredJobs])
      .sort(JOB_COMPARATORS[jobSort] || JOB_COMPARATORS.match),
    [filteredJobs, jobSort, jobView],
  );
  // All jobs can arrive as the whole catalog (searched on this device): show 20 at a time.
  const JOBS_PER_PAGE = 20;
  const [visibleJobCount, setVisibleJobCount] = useState(JOBS_PER_PAGE);
  useEffect(() => { setVisibleJobCount(JOBS_PER_PAGE); }, [jobView, searchTerms, titleQuery, locationQuery, jobFilters, jobSort]);
  const shownJobs = jobView === 'all' ? sortedJobs.slice(0, visibleJobCount) : sortedJobs;
  const hasMoreShownJobs = jobView === 'all' && sortedJobs.length > visibleJobCount;
  const highestVisibleMatch = jobView === 'recommended' && filteredJobs.length
    ? Math.max(...filteredJobs.map((job) => matchScoreOf(job) ?? 0))
    : null;
  const visibleSavedJobs = savedJobs.filter((saved) => saved.job_postings
    && !saved.job_postings.is_archived
    && (saved.job_postings.hiring_status || 'open') === 'open');
  const applicationForJob = (jobId) => applications.find((item) => item.jobId === jobId) || applicationIndex[jobId] || null;

  // Job cards always open the modal. A saved job may be outside the search results;
  // fetch its full details in that case rather than showing an empty modal.
  const selectedJob = jobs.find((job) => job.id === selectedJobId)
    || (externalSelectedJob?.id === selectedJobId ? externalSelectedJob : null);

  // Jobs outside the top recommendations have no match analysis yet.
  // Analyse the opened job on demand so every job can show a score.
  useEffect(() => {
    const job = selectedJob;
    if (!job || job.matchAnalysis || job.matchAnalysisError) return;
    if (analysisInFlightRef.current.has(job.id)) return;
    analysisInFlightRef.current.add(job.id);
    setAnalysingJobId(job.id);
    fetchMatchAnalyses([job.id]).then(({ analyses, error }) => {
      const analysis = analyses[job.id];
      const merge = (item) => {
        if (item?.id !== job.id) return item;
        return analysis
          ? { ...item, matchAnalysis: analysis, match: analysis.score, matchAnalysisError: '' }
          : { ...item, matchAnalysisError: error || 'No match analysis is available for this job.' };
      };
      setJobs((current) => current.map(merge));
      setExternalSelectedJob((current) => (current ? merge(current) : current));
    }).finally(() => {
      analysisInFlightRef.current.delete(job.id);
      setAnalysingJobId((current) => (current === job.id ? null : current));
    });
  }, [selectedJob, setJobs]);

  const selectJob = async (jobId, { quickApply = false } = {}) => {
    previousFocusRef.current = document.activeElement;
    setQuickApplyJobId(quickApply ? jobId : null);
    if (jobs.some((job) => job.id === jobId)) {
      setExternalSelectedJob(null);
      setSelectedJobId(jobId);
      return true;
    }
    setSavedError('');
    try {
      const { data, error } = await supabase.from('job_postings').select('*').eq('id', jobId).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('This job is no longer available.');
      let employerName = companyNames[data.recruiter_id];
      if (!employerName && data.recruiter_id) {
        const [employer] = await fetchPublicEmployers([data.recruiter_id]);
        employerName = employer?.companyName;
      }
      setExternalSelectedJob({ ...data, company_name: employerName || 'Company name not provided', match: null });
      setSelectedJobId(jobId);
      return true;
    } catch (error) {
      setQuickApplyJobId(null);
      setSavedError(error.message || 'Unable to open this saved job.');
      return false;
    }
  };
  const closeJobModal = () => {
    setSelectedJobId(null);
    setQuickApplyJobId(null);
    setExternalSelectedJob(null);
    requestAnimationFrame(() => previousFocusRef.current?.focus?.());
  };

  if (isLoading || !user) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center space-y-4 ${isDarkMode ? 'bg-[#090e15]' : 'bg-slate-50'}`}>
        <svg className="animate-spin h-10 w-10 text-[#ea6036]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-100" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className={`text-sm font-medium animate-pulse ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Loading workspace...</p>
      </div>
    );
  }

  return (
    <div className={`min-h-screen font-sans selection:bg-[#ea6036]/30 transition-colors duration-200 ${isDarkMode ? 'bg-[#090e15] text-slate-200' : 'bg-slate-50 text-slate-700'}`}>
      <TopHeader
        user={user}
        isDarkMode={isDarkMode}
        toggleTheme={() => setIsDarkMode(!isDarkMode)}
        openProfile={() => setProfileModalOpen(true)}
        logout={handleLogout}
        onHome={() => {
          setSelectedJobId(null);
          setExternalSelectedJob(null);
          setApplicationsOpen(false);
          setDetailApplicationId(null);
          setJobView('recommended');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onNotificationSelect={(notification) => {
          if (notification?.type === 'new_message' && notification.application_id) {
            navigate(`/messages?application=${notification.application_id}`); return;
          }
          if (notification?.application_id) setDetailApplicationId(notification.application_id);
          else { setApplicationsOpen(true); loadApplications(user.id); }
        }}
      />
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="mb-8">
          <p className={`text-sm mb-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Welcome back</p>
          <h1 className={`text-3xl sm:text-4xl font-serif mb-3 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
            Good to see you, {user?.name || 'There'}
          </h1>
          <p className={`text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            {!completion ? 'Loading your profile…' : completion.missing.length ? 'Finish your profile to improve your match scores across every listing.' : 'Your profile is complete.'}
          </p>
          {completion?.missing.length > 0 && (
            <ProfileCompletionMeter completion={completion} isDarkMode={isDarkMode} className="mt-4 max-w-3xl"
              onSelect={(section) => { setProfileSection(section); setProfileModalOpen(true); }} />
          )}
        </div>

        <div className={`flex flex-col md:flex-row items-center gap-3 p-2 rounded-2xl border mb-8 shadow-lg transition-colors ${isDarkMode ? 'bg-[#121b27] border-white/5' : 'bg-white border-slate-200'}`}>
          <div className={`flex-1 flex items-center px-4 w-full border-b md:border-b-0 md:border-r pb-2 md:pb-0 ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
            <svg className="w-5 h-5 text-slate-500 mr-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
            <input type="text" value={titleQuery} onChange={(event) => setTitleQuery(event.target.value)} placeholder="Job title, skill, or company" className={`w-full bg-transparent border-none focus:ring-0 text-sm py-2 outline-none ${isDarkMode ? 'text-white placeholder-slate-500' : 'text-slate-900 placeholder-slate-400'}`} />
          </div>
          <div className="flex-1 flex items-center px-4 w-full">
            <svg className="w-5 h-5 text-slate-500 mr-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
            <PhLocationSelect mode="search" includeRemote value={locationQuery} onChange={setLocationQuery}
              ariaLabel="Filter jobs by city or province" placeholder="City or province" isDarkMode={isDarkMode} className="w-full"
              inputClassName={`w-full bg-transparent border-none focus:ring-0 text-sm py-2 outline-none ${isDarkMode ? 'text-white placeholder-slate-500' : 'text-slate-900 placeholder-slate-400'}`} />
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto px-2 md:px-0 mt-2 md:mt-0">
            <button type="button" onClick={() => setFilterModalOpen(true)} aria-label={activeFilterCount ? `Filters, ${activeFilterCount} active` : 'Filters'} className={`relative p-2.5 rounded-xl transition-colors border ${activeFilterCount ? 'border-[#ea6036] text-[#ea6036]' : ''} ${isDarkMode ? `bg-[#1a2636] hover:bg-[#233348] ${activeFilterCount ? '' : 'text-slate-300 border-white/5'}` : `bg-slate-100 hover:bg-slate-200 ${activeFilterCount ? '' : 'text-slate-600 border-slate-200'}`}`}>
              {activeFilterCount > 0 && <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ea6036] px-1 text-[9px] font-bold text-white">{activeFilterCount}</span>}
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"></path></svg>
            </button>
            <button type="button" onClick={() => setJobView('all')} className="flex-1 md:flex-none px-8 py-2.5 bg-[#ea6036] hover:bg-[#d8552e] text-white text-sm font-bold uppercase tracking-wider rounded-xl transition-colors shadow-lg">
              Search
            </button>
          </div>
        </div>

        {/* Desktop: Recommended on the left, Saved jobs on the right. On mobile they stack. */}
        {savedError && <p role="alert" className="mb-3 text-xs text-red-500">{savedError}</p>}
        <div className="mb-12 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)] lg:gap-8">
          <section aria-label={jobView === 'recommended' ? 'Recommended job listings' : 'All job listings'} className="min-w-0">
            <div className="mb-4 flex min-h-8 flex-wrap items-center gap-2">
              <h2 className={`break-words text-xl font-serif ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                {jobView === 'recommended' ? 'Recommended' : 'All jobs'}
              </h2>
              {highestVisibleMatch !== null && !jobsLoading && !recommendationsLoading && !jobsError && (
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${isDarkMode ? 'bg-[#4fa784]/15 text-[#75c5a3]' : 'bg-emerald-50 text-emerald-700'}`}>
                  Best match {highestVisibleMatch}%
                </span>
              )}
              {!jobsError && (jobsLoading || (jobView === 'recommended' && recommendationsLoading)) &&
                <span aria-live="polite" className={`text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  {jobsLoading ? 'Loading jobs' : 'Finding matches'}
                </span>}
              <label className={`flex w-full items-center gap-1.5 text-xs sm:ml-auto sm:w-auto ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Sort by
                <select value={jobSort} onChange={(event) => setJobSort(event.target.value)}
                  disabled={jobsLoading || (jobView === 'recommended' && recommendationsLoading)}
                  className={`min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-[#ea6036]/40 sm:flex-none ${isDarkMode ? 'border-white/10 bg-[#1a2636] text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
                  {JOB_SORTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <div className={`inline-flex w-full rounded-lg border p-0.5 sm:w-auto ${isDarkMode ? 'border-white/10 bg-[#1a2636]' : 'border-slate-200 bg-slate-100'}`} role="group" aria-label="Job listing view">
                {[
                  { key: 'recommended', label: 'Recommended' },
                  { key: 'all', label: 'All jobs' },
                ].map(({ key, label }) => (
                  <button key={key} type="button" onClick={() => setJobView(key)} aria-pressed={jobView === key}
                    className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-none ${jobView === key
                      ? 'bg-[#ea6036] text-white shadow-sm'
                      : isDarkMode ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-white'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {jobsError ? (
              <div role="alert" className={`rounded-2xl p-6 text-sm ${isDarkMode ? 'bg-[#121b27] text-slate-300' : 'bg-white text-slate-600'}`}>
                <p>Unable to load job listings: {jobsError}</p>
                <button type="button" onClick={reloadJobs} className="mt-3 font-bold text-[#ea6036] hover:underline">Retry</button>
              </div>
            ) : jobsLoading ? (
              <div className="space-y-3">
                {[0, 1].map((index) => <JobSkeleton key={index} isDarkMode={isDarkMode} />)}
              </div>
            ) : jobView === 'recommended' && recommendationsLoading ? (
              <div role="status" aria-live="polite" className={`flex flex-col items-start gap-4 rounded-2xl border p-6 sm:flex-row sm:items-center ${isDarkMode ? 'border-white/10 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm'}`}>
                <span aria-hidden="true" className="h-8 w-8 shrink-0 animate-spin rounded-full border-[3px] border-[#ea6036]/20 border-t-[#ea6036]" />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Finding your best matches</p>
                  <p className={`mt-1 text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    You can browse all jobs while we calculate your recommendations.
                  </p>
                </div>
                <button type="button" onClick={() => setJobView('all')} className="shrink-0 rounded-lg bg-[#ea6036] px-4 py-2 text-sm font-semibold text-white hover:bg-[#d9532b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]">
                  Browse all jobs
                </button>
              </div>
            ) : jobView === 'recommended' && recommendationsError ? (
              <div role="alert" className={`rounded-2xl p-6 text-sm ${isDarkMode ? 'bg-[#121b27] text-slate-300' : 'bg-white text-slate-600'}`}>
                <p>Could not load recommendations: {recommendationsError}</p>
                <button type="button" onClick={() => setJobView('all')} className="mt-3 font-bold text-[#ea6036] hover:underline">Browse all jobs</button>
              </div>
            ) : filteredJobs.length === 0 ? (
              <p className={`rounded-2xl p-6 text-sm ${isDarkMode ? 'bg-[#121b27] text-slate-400' : 'bg-white text-slate-500'}`}>
                {activeFilterCount > 0 ? (
                  <>No jobs match your filters. <button type="button" onClick={() => setJobFilters(DEFAULT_JOB_FILTERS)} className="font-semibold text-[#ea6036] hover:underline">Clear filters</button></>
                ) : jobView === 'recommended'
                  ? `No strong matches yet (at least ${RECOMMENDATION_MIN_SCORE}% needed). Update your profile or browse All jobs.`
                  : hasMoreJobs ? 'No jobs on this page match your filters. Load more to keep browsing.' : 'No jobs match your search right now.'}
              </p>
            ) : (
              <div className="space-y-3">
                {shownJobs.map((job) => (
                  <JobListItem key={job.id} job={job} isSelected={job.id === selectedJobId}
                    isApplied={Boolean(applicationForJob(job.id) && !['Withdrawn', 'Rejected'].includes(applicationForJob(job.id).status))}
                    canQuickApply={(() => {
                      if (job.is_archived || (job.hiring_status || 'open') !== 'open') return false;
                      const prior = applicationForJob(job.id);
                      if (!prior || prior.status === 'Withdrawn') return true;
                      if (prior.status !== 'Rejected') return false;
                      const rejectedAt = Date.parse(prior.statusUpdatedAt || prior.appliedAt);
                      return Number.isFinite(rejectedAt) && Date.now() - rejectedAt >= 30 * 86400000;
                    })()}
                    isSaved={savedJobs.some((saved) => saved.job_posting_id === job.id)}
                    isSaving={savingJobIds.includes(job.id)}
                    logoUrl={companyLogos[job.recruiter_id] || null}
                    onSelect={selectJob} onQuickApply={(jobId) => selectJob(jobId, { quickApply: true })}
                    onVisible={jobView === 'all' ? requestPagedMatch : undefined}
                    onToggleSave={toggleSavedJob} isDarkMode={isDarkMode} />
                ))}
              </div>
            )}
            {jobView === 'all' && (hasMoreShownJobs || hasMoreJobs) && !allJobsLoading && !allJobsError &&
              <button type="button" onClick={() => (hasMoreShownJobs ? setVisibleJobCount((count) => count + JOBS_PER_PAGE) : loadMoreJobs())} disabled={loadingMoreJobs}
                className={`mt-4 w-full rounded-xl border px-4 py-3 text-sm font-semibold text-[#ea6036] disabled:opacity-50 ${isDarkMode ? 'border-white/10 hover:bg-white/5' : 'border-slate-200 bg-white hover:bg-orange-50'}`}>
                {loadingMoreJobs ? 'Loading…' : 'Load more jobs'}
              </button>}
            <p className={`mt-4 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              <button type="button" onClick={() => setProfileModalOpen(true)} className="text-[#3c8eec] hover:underline">Update your profile</button> to improve matching. Jobs lacking a recommendation score or failing the nursing qualification check remain searchable in All jobs.
            </p>
          </section>

          <aside aria-label="Your applications and saved jobs" className="min-w-0">
            <ApplicationPipelinePanel
              applications={applications}
              isLoading={applicationsLoading && !hasLoadedApplications}
              error={hasLoadedApplications ? '' : applicationsError}
              hasMore={hasMoreApplications}
              isDarkMode={isDarkMode}
              onRetry={() => loadApplications(user.id, { force: true })}
              onSelect={(application) => setDetailApplicationId(application.id)}
              onViewAll={() => { setApplicationsOpen(true); loadApplications(user.id); }}
              onBrowse={() => setJobView('all')}
            />
            <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
              <h2 className={`text-xl font-serif ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Saved jobs</h2>
              <span className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                {visibleSavedJobs.length} saved
              </span>
            </div>
            {visibleSavedJobs.length === 0 ? (
              <div className={`rounded-2xl border px-5 py-8 text-center ${isDarkMode ? 'border-white/10 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm'}`}>
                <svg className="mx-auto mb-3 h-8 w-8 text-[#ea6036]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-4-6 4V4.75Z" /></svg>
                <p className={`text-sm ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                  Bookmark a recommended job and it will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {(showAllSaved ? visibleSavedJobs : visibleSavedJobs.slice(0, 3)).map((saved) => {
                  const job = jobs.find((entry) => entry.id === saved.job_posting_id) || saved.job_postings;
                  const company = job.company_name || companyNames[job.recruiter_id] || 'Company name not provided';
                  return (
                    <SavedJobCard key={saved.id} saved={saved} job={job} company={company}
                      logoUrl={companyLogos[job.recruiter_id] || null}
                      isDarkMode={isDarkMode} isSaving={savingJobIds.includes(job.id)}
                      onOpen={selectJob} onRemove={toggleSavedJob} />
                  );
                })}
                {visibleSavedJobs.length > 3 && (
                  <button type="button" onClick={() => setShowAllSaved((current) => !current)}
                    className={`flex w-full items-center justify-end gap-2 py-2 text-sm font-semibold hover:underline ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                    {showAllSaved ? 'Show less' : `View all (${visibleSavedJobs.length})`}
                    <svg className={`h-4 w-4 ${showAllSaved ? '-rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" /></svg>
                  </button>
                )}
              </div>
            )}
          </aside>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 lg:gap-8">
          {[
            { value: String(applications.filter((a) => !['Rejected', 'Withdrawn'].includes(a.status)).length), label: "Active applications" },
            { value: String(applications.filter((a) => a.status === 'Interview').length), label: "Interview requests" },
            (() => {
              const scored = applications.filter((a) => a.status !== 'Withdrawn' && a.matchScore != null);
              return { value: scored.length ? `${Math.round(scored.reduce((sum, a) => sum + Number(a.matchScore), 0) / scored.length)}%` : "—", label: "Average match score" };
            })()
          ].map((stat, idx) => (
            <div key={idx} className={`p-6 rounded-2xl border ${isDarkMode ? 'bg-[#121b27] border-white/5' : 'bg-white border-slate-200 shadow-sm'}`}>
              <span className={`block text-4xl font-serif font-bold mb-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{stat.value}</span>
              <span className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{stat.label}</span>
            </div>
          ))}
        </div>
      </main>

      {selectedJob && (
        <JobDetailsModal key={selectedJob.id} job={selectedJob} profile={profile} userId={user.id}
          startWithApply={quickApplyJobId === selectedJob.id}
          application={applicationForJob(selectedJob.id)}
          logoUrl={companyLogos[selectedJob.recruiter_id] || null}
          companyInfo={companyDetails[selectedJob.recruiter_id] || null} isDarkMode={isDarkMode}
          isSaved={savedJobs.some((saved) => saved.job_posting_id === selectedJob.id)}
          isSaving={savingJobIds.includes(selectedJob.id)}
          savedError={savedError}
          onToggleSave={toggleSavedJob} onClose={closeJobModal}
          onEditProfile={() => setProfileModalOpen(true)}
          onViewApplication={(applicationId) => setDetailApplicationId(applicationId)}
          isAnalysing={analysingJobId === selectedJob.id}
          onApplied={() => loadApplications(user.id, { force: true })}
          onApplySuccess={() => {
            setSuccessToast(`Application submitted for ${selectedJob.title}.`);
            window.setTimeout(() => setSuccessToast(''), 4000);
          }} />
      )}
      {successToast && <div role="status" aria-live="polite" className="fixed bottom-5 right-5 z-40 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white shadow-xl">{successToast}</div>}
      {isApplicationsOpen && (
        <ApplicationsModal
          applications={applications}
          isLoading={applicationsLoading && !hasLoadedApplications}
          hasMore={hasMoreApplications}
          isLoadingMore={applicationsLoadingMore}
          onLoadMore={() => loadApplications(user.id, { offset: applications.length })}
          error={applicationsError}
          onClose={() => setApplicationsOpen(false)}
          onSelect={(application) => setDetailApplicationId(application.id)}
          isDarkMode={isDarkMode}
        />
      )}
      {detailApplicationId && (
        <ApplicationDetailModal
          key={detailApplicationId}
          applicationId={detailApplicationId}
          isDarkMode={isDarkMode}
          onChanged={() => loadApplications(user.id, { force: true })}
          onClose={() => setDetailApplicationId(null)}
          onViewJob={async (jobId) => {
            const opened = await selectJob(jobId);
            if (opened) {
              setDetailApplicationId(null);
              setApplicationsOpen(false);
            }
            return opened;
          }}
        />
      )}
      {isFilterModalOpen && <FilterModal onClose={() => setFilterModalOpen(false)} isDarkMode={isDarkMode} value={jobFilters} onApply={setJobFilters} />}
      {isProfileModalOpen && (
        <ProfileModal
          user={user}
          onProfileChanged={() => { reloadRecommendations(); reloadAllJobs(); }}
          initialSection={profileSection}
          onClose={async () => {
            setProfileModalOpen(false);
            setProfileSection(null);
            if (!user?.id) return;
            const { data, error } = await supabase.from('candidate_profiles')
              .select('*').eq('id', user.id).maybeSingle();
            if (!error && data) setProfile(data);
          }}
          onLogout={handleLogout}
          isDarkMode={isDarkMode}
        />
      )}
    </div>
  );
}

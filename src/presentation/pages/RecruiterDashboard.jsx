import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountRole, getCurrentUser, logoutUser } from '../../data/services/authService';
import { apiFetch } from '../../data/services/apiClient';
import { candidateDisplay } from '../../data/services/candidateDisplay';
import { supabase } from '../../../supabaseClient.js';
import { TopHeader } from '../components/TopHeader';
import { CompanyProfileModal } from '../components/CompanyProfileModal';
import { ProfileModal } from '../components/ProfileModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { JobListingItem } from '../components/JobListingItem';
import { JOB_STATUS_FILTERS, useJobListings } from '../../hooks/useJobListings';
import { PipelinePage } from './PipelinePage';
import { FileUploadField } from '../components/FileUploadField';
import { useJobAttachments } from '../../hooks/useJobAttachments';
import { useTheme } from '../../hooks/useTheme';
import { RichJobEditor } from '../components/RichJobEditor';
import { jobTextOnly } from '../../data/services/jobText';
import { MatchAnalysis } from '../components/MatchAnalysis';
import { EXPERIENCE_LEVELS, JOB_CATEGORIES } from '../../data/jobOptions';
import { validateJobFields } from '../../data/validation';
import { getApplicationMatchSnapshot } from '../../data/applicationMatchSnapshot';
import { JobImportModal } from '../components/JobImportModal';
import { PhLocationSelect } from '../components/PhLocationSelect';
import { PipelineActivity, PipelineTracking } from '../components/PipelineTracking';
import { usePipelineTracking } from '../../hooks/usePipelineTracking';

// The map library is only downloaded when a recruiter opens Applicant Locations.
const LocationAnalyticsPage = lazy(() => import('./LocationAnalyticsPage'));

const emptyJobForm = {
  title: '', location: '', work_type: 'Remote', employment_type: 'Full-time', description: '', requirements: '',
  required_skills: '', preferred_skills: '',
  experience_level: '', job_category: '', salary_min: '', salary_max: '',
};
const parseSkillInput = (value) => String(value || '').split(',').map((tag) => tag.trim()).filter(Boolean);
const jobWithSkillTags = (form) => ({ ...form,
  required_skills: parseSkillInput(form.required_skills),
  preferred_skills: parseSkillInput(form.preferred_skills),
});

// Character limits for long text fields (adjust to taste)
const JOB_TEXT_LIMITS = {
  description: 5000,   // roughly 700-900 words, typical for a full job post
  requirements: 3000,  // roughly 400-500 words
};

const formatPostedDate = (createdAt) => `Posted ${new Date(createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

const APPLICATION_SELECT = `
  id, match_score, status, applied_at, job_id, candidate_id,
  job_postings!inner(title, recruiter_id),
  candidate_profiles(firstName, lastName, email)
`;

function Badge({ children, positive = false, isDarkMode }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${positive ? (isDarkMode ? 'bg-[#4fa784]/15 text-[#4fa784]' : 'bg-[#4fa784]/15 text-emerald-700') : (isDarkMode ? 'bg-white/10 text-slate-400' : 'bg-slate-100 text-slate-500')}`}>
      {children}
    </span>
  );
}

function Sidebar({ active, onNavigate, isDarkMode }) {
  const items = [['home', 'Dashboard'], ['jobs', 'Job Listings'], ['pipeline', 'Pipeline'], ['locations', 'Applicant Locations']];
  return (
    <aside className={`w-full min-w-0 border-b px-4 py-3 transition-colors duration-200 lg:w-[250px] lg:shrink-0 lg:border-b-0 lg:border-r lg:px-5 lg:py-8 ${isDarkMode ? 'bg-[#090e15] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
      <div className={`mb-4 hidden text-xs font-bold uppercase tracking-wider lg:block ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
        Menu
      </div>
      <nav aria-label="Recruiter sections" className="flex gap-1.5 overflow-x-auto lg:flex-col lg:overflow-visible">
        {items.map(([id, label]) => (
          <button
            key={id}
            onClick={() => onNavigate(id)}
            className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-left text-sm transition-all duration-200 lg:w-full lg:py-3 ${active === id ? 'bg-[#ea6036] text-white font-semibold shadow-md' : (isDarkMode ? 'text-slate-400 hover:bg-[#121b27] hover:text-white' : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900')}`}
          >
            {label}
          </button>
        ))}
      </nav>
    </aside>
  );
}

function CloseButton({ onClick, isDarkMode }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className={`p-2 rounded-full transition-colors ${isDarkMode ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}>
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
    </button>
  );
}

/* ------------------------------------------------------------------ Job form (create + edit) */
function JobFormModal({ mode, form, setForm, jobId, recruiterId, onClose, onSubmit, isSubmitting, isDraft, message, isDarkMode }) {
  const isEdit = mode === 'edit';
  const [fieldErrors, setFieldErrors] = useState({});
  const attachmentState = useJobAttachments(jobId, recruiterId, isEdit || Boolean(jobId));
  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: '' }));
  };
  const inputBg = isDarkMode ? 'bg-[#0a121c] border-white/10 text-white focus:border-[#ea6036]' : 'bg-white border-slate-300 text-slate-900 focus:border-[#ea6036] focus:ring-1 focus:ring-[#ea6036]';
  const inputError = isDarkMode ? 'bg-[#0a121c] border-red-500 ring-1 ring-red-500 text-white' : 'bg-red-50/40 border-red-500 ring-1 ring-red-500 text-slate-900';
  // Field styling: red border once a submit found the field empty or invalid.
  const fieldClass = (field) => (fieldErrors[field] ? inputError : inputBg);
  const labelColor = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const requiredMark = <span className="font-normal normal-case tracking-normal text-red-500"> (required)</span>;
  const locationRequired = form.work_type !== 'Remote';
  const requestClose = () => {
    if (isSubmitting || submitPending.current) return;
    onClose();
  };
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onClose]);
  const submitPending = useRef(false);
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitPending.current) return;
    const errors = validateJobFields(jobWithSkillTags(form));
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) {
      // Bring the first highlighted field into view.
      requestAnimationFrame(() => {
        const first = event.target.querySelector('[aria-invalid="true"]');
        first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (first?.matches('input, select')) first.focus({ preventScroll: true });
      });
      return;
    }
    if (attachmentState.isLoading || attachmentState.validationErrors.length) return;
    submitPending.current = true;
    try {
      await onSubmit(attachmentState);
    } finally {
      submitPending.current = false;
    }
  };
  const downloadAttachment = async (attachment) => {
    const downloadWindow = window.open('about:blank', '_blank');
    const url = await attachmentState.getDownloadUrl(attachment.file_path);
    if (downloadWindow && url) {
      downloadWindow.opener = null;
      downloadWindow.location = url;
    } else {
      downloadWindow?.close();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close job form" className={`fixed inset-0 backdrop-blur-sm transition-opacity ${isDarkMode ? 'bg-[#04080e]/80' : 'bg-slate-900/30'}`} onClick={requestClose} />
      <form onSubmit={handleSubmit} noValidate className={`relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl shadow-2xl transition-colors ${isDarkMode ? 'border border-[#1b2b3b] bg-[#0d1622]' : 'border border-slate-200 bg-white'}`}>
        <header className={`flex shrink-0 items-start justify-between gap-4 border-b p-6 sm:px-8 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
          <div className="min-w-0">
            <h2 className={`text-2xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{isEdit ? 'Edit job listing' : 'Post a new job listing'}</h2>
            <p className={`mt-1 text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{isEdit ? 'Update the details candidates see. Match scores are recalculated on save.' : 'Add the role details candidates will see.'}</p>
          </div>
          <CloseButton onClick={requestClose} isDarkMode={isDarkMode} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-6 sm:px-8">
          <div className="grid gap-5 md:grid-cols-2">
            <label className="flex flex-col gap-1.5 md:col-span-2">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>Job title{requiredMark}</span>
              <input required aria-required="true" aria-invalid={Boolean(fieldErrors.title)} maxLength={150} value={form.title} onChange={(e) => updateField('title', e.target.value)} placeholder="e.g. Senior Product Designer" className={`rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('title')}`} />
              {fieldErrors.title && <span role="alert" className="text-xs text-red-500">{fieldErrors.title}</span>}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>
                Location
                {locationRequired
                  ? <span className="font-normal normal-case tracking-normal text-red-500"> (required for {form.work_type})</span>
                  : <span className="font-normal normal-case tracking-normal"> (optional for Remote)</span>}
              </span>
              <PhLocationSelect value={form.location || ''} onChange={(value) => updateField('location', value)}
                ariaLabel="Job location" placeholder="Select a city or province" isDarkMode={isDarkMode} invalid={Boolean(fieldErrors.location)}
                inputClassName={`w-full rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('location')}`} />
              {fieldErrors.location && <span role="alert" className="text-xs text-red-500">{fieldErrors.location}</span>}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>Work type{requiredMark}</span>
              <select aria-required="true" aria-invalid={Boolean(fieldErrors.work_type)} value={form.work_type} onChange={(e) => { updateField('work_type', e.target.value); setFieldErrors((current) => ({ ...current, location: '' })); }} className={`rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('work_type')}`}>
                <option>Remote</option><option>Hybrid</option><option>On-site</option>
              </select>
              {fieldErrors.work_type && <span role="alert" className="text-xs text-red-500">{fieldErrors.work_type}</span>}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>Employment type{requiredMark}</span>
              <select aria-required="true" aria-invalid={Boolean(fieldErrors.employment_type)} value={form.employment_type} onChange={(e) => updateField('employment_type', e.target.value)} className={`rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('employment_type')}`}>
                <option>Full-time</option><option>Part-time</option><option>Contract</option>
              </select>
              {fieldErrors.employment_type && <span role="alert" className="text-xs text-red-500">{fieldErrors.employment_type}</span>}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>Experience level <span className="font-normal normal-case tracking-normal">(optional)</span></span>
              <select value={form.experience_level || ''} onChange={(e) => updateField('experience_level', e.target.value)} className={`rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${inputBg}`}>
                <option value="">Not specified</option>
                {EXPERIENCE_LEVELS.map((level) => <option key={level}>{level}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 md:col-span-2">
              <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>Job category <span className="font-normal normal-case tracking-normal">(optional)</span></span>
              <select value={form.job_category || ''} onChange={(e) => updateField('job_category', e.target.value)} className={`rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${inputBg}`}>
                <option value="">Not specified</option>
                {JOB_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <fieldset className="flex flex-col gap-1.5 md:col-span-2">
              <legend className={`mb-1.5 text-xs font-bold uppercase tracking-wider ${labelColor}`}>Monthly salary (₱) <span className="font-normal normal-case tracking-normal">(optional)</span></legend>
              <div className="flex items-center gap-3">
                <input type="number" inputMode="numeric" min="0" step="1" aria-label="Minimum monthly salary" aria-invalid={Boolean(fieldErrors.salary_min)} value={form.salary_min ?? ''} onChange={(e) => updateField('salary_min', e.target.value)} placeholder="Min, e.g. 25000" className={`w-full rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('salary_min')}`} />
                <span className={labelColor}>–</span>
                <input type="number" inputMode="numeric" min="0" step="1" aria-label="Maximum monthly salary" aria-invalid={Boolean(fieldErrors.salary_max)} value={form.salary_max ?? ''} onChange={(e) => updateField('salary_max', e.target.value)} placeholder="Max, e.g. 35000" className={`w-full rounded-xl px-4 py-3 text-sm outline-none border transition-colors ${fieldClass('salary_max')}`} />
              </div>
              <span className={`text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Leave blank to hide the salary. Fill in one or both.</span>
              {(fieldErrors.salary_min || fieldErrors.salary_max) && <span className="text-xs text-red-500">{fieldErrors.salary_min || fieldErrors.salary_max}</span>}
            </fieldset>
            <RichJobEditor
              id="job-description"
              label="Description"
              value={form.description}
              onChange={(value) => updateField('description', value)}
              placeholder="Describe the role and responsibilities"
              maxLength={JOB_TEXT_LIMITS.description}
              isDarkMode={isDarkMode}
              required
              error={fieldErrors.description}
            />
            <RichJobEditor
              id="job-requirements"
              label="Requirements"
              value={form.requirements}
              onChange={(value) => updateField('requirements', value)}
              placeholder="List the minimum qualifications and skills"
              maxLength={JOB_TEXT_LIMITS.requirements}
              isDarkMode={isDarkMode}
              required
              error={fieldErrors.requirements}
            />
            {[
              ['required_skills', 'Required skills', 'React, TypeScript, SQL'],
              ['preferred_skills', 'Preferred skills', 'AWS, Docker'],
            ].map(([field, label, placeholder]) => (
              <label key={field} className="flex flex-col gap-1.5 md:col-span-2">
                <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>{label} <span className="font-normal normal-case tracking-normal">(optional)</span></span>
                <input value={form[field] || ''} onChange={(event) => { updateField(field, event.target.value); setFieldErrors((current) => ({ ...current, skills: '' })); }} placeholder={placeholder} aria-label={label} aria-invalid={Boolean(fieldErrors.skills)} className={`rounded-xl border px-4 py-3 text-sm outline-none ${fieldErrors.skills ? inputError : inputBg}`} />
                <span className={`text-xs ${labelColor}`}>Separate skills with commas.</span>
                <span className="flex flex-wrap gap-1.5">{parseSkillInput(form[field]).map((tag) => <span key={tag} className="rounded-full bg-[#ea6036]/15 px-2 py-0.5 text-xs text-[#ea6036]">{tag}</span>)}</span>
              </label>
            ))}
            {fieldErrors.skills && <p role="alert" className="text-xs text-red-500 md:col-span-2">{fieldErrors.skills}</p>}
            <FileUploadField
              files={attachmentState.files}
              attachments={attachmentState.attachments}
              validationErrors={attachmentState.validationErrors}
              uploadError={attachmentState.error}
              isLoading={attachmentState.isLoading}
              isSubmitting={isSubmitting}
              isDarkMode={isDarkMode}
              onAddFiles={attachmentState.addFiles}
              onRemoveFile={attachmentState.removeFile}
              onRemoveAttachment={async (attachment) => { await attachmentState.deleteAttachment(attachment.id); }}
              onDownloadAttachment={downloadAttachment}
            />
          </div>
        </div>
        <footer className={`flex shrink-0 justify-end gap-3 border-t p-5 sm:px-8 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
          <button type="button" onClick={requestClose} className={`rounded-xl border px-6 py-2.5 text-sm font-bold transition-colors ${isDarkMode ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-slate-300 text-slate-600 hover:bg-slate-50'}`}>Cancel</button>
          <button type="submit" disabled={isSubmitting || attachmentState.isLoading} className="rounded-xl px-6 py-2.5 text-sm font-bold text-white bg-[#ea6036] hover:bg-[#d8552e] shadow-md transition-all disabled:cursor-not-allowed disabled:opacity-60">
            {isSubmitting ? <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />{isEdit ? 'Saving...' : 'Publishing...'}</span> : (attachmentState.isLoading ? 'Loading attachments…' : (isDraft || !isEdit ? 'Publish listing' : 'Save changes'))}
          </button>
        </footer>
      </form>
      {message?.type === 'error' && (
        <div role="alert" aria-live="assertive" className={`fixed bottom-5 right-5 z-[60] max-w-md rounded-xl border px-4 py-3 text-sm font-medium shadow-xl ${isDarkMode ? 'border-red-900/50 bg-[#36191b] text-red-100' : 'border-red-200 bg-red-50 text-red-700'}`}>
          {message.text}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Review applications modal */

function ReviewApplicationsModal({ job, onClose, isDarkMode }) {
  const PAGE_SIZE = 20;
  const navigate = useNavigate();
  const [applications, setApplications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewCandidate, setPreviewCandidate] = useState(null);
  const [expandedApplicationId, setExpandedApplicationId] = useState(null);
  const [withdrawnCount, setWithdrawnCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const loadMoreRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (offset = 0) => {
      if (offset) setLoadingMore(true);
      else setIsLoading(true);
      setError('');
      const [{ data, error: queryError, count }, withdrawn] = await Promise.all([supabase
        .from('applications')
        .select('id, match_score, status, applied_at, candidate_id, applicant_details, candidate_profiles(firstName, lastName, email)', { count: 'exact' })
        .eq('job_id', job.id)
        .neq('status', 'Withdrawn')
        .order('match_score', { ascending: false })
        .order('applied_at', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1),
        offset ? Promise.resolve(null) : supabase.from('applications').select('id', { count: 'exact', head: true })
          .eq('job_id', job.id).eq('status', 'Withdrawn')]);
      if (cancelled) return;
      if (queryError) setError(queryError.message);
      else {
        setApplications((current) => offset ? [...current, ...(data || [])] : (data || []));
        setTotalCount(count || 0);
        setHasMore(offset + (data || []).length < (count || 0));
        if (withdrawn && !withdrawn.error) setWithdrawnCount(withdrawn.count || 0);
      }
      setIsLoading(false);
      setLoadingMore(false);

    };
    load();
    loadMoreRef.current = load;
    return () => { cancelled = true; };
  }, [job.id]);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
        <div className={`fixed inset-0 backdrop-blur-sm ${isDarkMode ? 'bg-[#04080e]/80' : 'bg-slate-900/30'}`} onClick={onClose}></div>
        <div className={`relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl shadow-2xl ${isDarkMode ? 'bg-[#0d1622] border border-[#1b2b3b]' : 'bg-white border border-slate-200'}`}>
          <div className={`flex items-start justify-between gap-4 border-b p-6 ${isDarkMode ? 'border-white/5' : 'border-slate-200'}`}>
            <div>
              <div className={`mb-1 text-xs font-semibold uppercase tracking-wider ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-600'}`}>Applications</div>
              <h2 className={`text-2xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{job.title}</h2>
              <p className={`mt-1 text-sm ${muted}`}>
                {isLoading ? 'Loading applicants...' : `${totalCount} ${totalCount === 1 ? 'candidate' : 'candidates'}, ranked by score at application${withdrawnCount ? ` · ${withdrawnCount} withdrew` : ''}`}
              </p>
            </div>
            <CloseButton onClick={onClose} isDarkMode={isDarkMode} />
          </div>

          <div className="overflow-y-auto p-6">
            {error && <p className="mb-4 text-sm text-red-500">{error}</p>}
            {isLoading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => <div key={i} className={`h-16 animate-pulse rounded-xl ${isDarkMode ? 'bg-[#121b27]' : 'bg-slate-100'}`} />)}
              </div>
            ) : applications.length === 0 ? (
              <p className={`py-10 text-center text-sm ${muted}`}>No one has applied to this position yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {applications.map((app) => {
                  const person = candidateDisplay(app);
                  const score = app.match_score ? Math.round(app.match_score) : 0;
                  const analysis = getApplicationMatchSnapshot(app);
                  const canExpand = Boolean(app.applicant_details);
                  return (
                    <li key={app.id} className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'}`}>
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ea6036] text-xs font-bold text-white">{person.initials}</div>
                        <div className="min-w-0">
                          <div className={`truncate text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{person.name}</div>
                          <div className={`truncate text-xs ${muted}`}>{person.email} · Applied {new Date(app.applied_at).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <div className={`h-2 w-[60px] rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                            <div className={`h-full rounded-full ${isDarkMode ? 'bg-[#4fa784]' : 'bg-emerald-500'}`} style={{ width: `${score}%` }} />
                          </div>
                          <strong className={`text-sm ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-600'}`}>{score}%</strong>
                        </div>
                        <button
                          onClick={() => setPreviewCandidate({ id: app.candidate_id, ...person })}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${isDarkMode ? 'border-white/10 text-slate-300 hover:bg-[#1a2636]' : 'border-slate-300 text-slate-600 hover:bg-white'}`}
                        >
                          View profile
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/messages?application=${app.id}`)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${isDarkMode ? 'border-white/10 text-slate-300 hover:bg-[#1a2636]' : 'border-slate-300 text-slate-600 hover:bg-white'}`}
                        >
                          Message
                        </button>
                        {canExpand && (
                          <button
                            type="button"
                            aria-expanded={expandedApplicationId === app.id}
                            onClick={() => setExpandedApplicationId((current) => current === app.id ? null : app.id)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ea6036] ${isDarkMode ? 'border-white/10 text-slate-300 hover:bg-[#1a2636]' : 'border-slate-300 text-slate-600 hover:bg-white'}`}
                          >
                            {expandedApplicationId === app.id ? 'Hide application' : 'View application'}
                          </button>
                        )}
                      </div>
                      {expandedApplicationId === app.id && (
                        <section className={`basis-full rounded-xl border p-4 ${isDarkMode ? 'border-white/10 bg-[#0a121c]' : 'border-slate-200 bg-white'}`} aria-label={`Match score breakdown for ${person.name}`}>
                          <MatchAnalysis
                            job={{ id: `app-${app.id}`, matchAnalysis: analysis,
                              matchAnalysisError: analysis ? '' : 'The requirement breakdown was not saved when this application was submitted. The counts are unavailable; its score and submitted resume remain unchanged.' }}
                            audience="recruiter"
                            candidateSkills={app.applicant_details?.skills}
                            title={`Why ${score}%?`}
                            isDarkMode={isDarkMode}
                            showUnavailableCounts={!analysis}
                          />
                        </section>
                      )}
                      {expandedApplicationId === app.id && app.applicant_details && (
                        <section className={`basis-full rounded-xl border p-4 text-xs ${isDarkMode ? 'border-white/10 bg-[#0a121c] text-slate-300' : 'border-slate-200 bg-white text-slate-700'}`} aria-label={`Application details for ${person.name}`}>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <h3 className="mb-2 font-bold">Personal profile</h3>
                              <dl className="space-y-1">
                                {[
                                  ['Name', app.applicant_details.fullName],
                                  ['Email', app.applicant_details.email],
                                  ['Phone', app.applicant_details.phone],
                                  ['Location', app.applicant_details.location],
                                  ['Headline', app.applicant_details.headline],
                                  ['Profile link', app.applicant_details.profileUrl],
                                  ['Summary', app.applicant_details.summary],
                                  ['Years of experience', app.applicant_details.yearsExperience],
                                  ['Cover note', app.applicant_details.coverNote],
                                ].filter(([, value]) => value).map(([label, value]) => (
                                  <div key={label}><dt className="inline font-semibold">{label}: </dt><dd className="inline whitespace-pre-line break-words">{String(value)}</dd></div>
                                ))}
                                {Object.entries(app.applicant_details.links || {})
                                  .filter(([key, value]) => key !== 'linkedin' && key !== 'portfolio' && value)
                                  .map(([key, value]) => (
                                    <div key={key}><dt className="inline font-semibold">{key}: </dt><dd className="inline break-words">{String(value)}</dd></div>
                                  ))}
                              </dl>
                            </div>
                            <div className="space-y-3">
                              <div>
                                <h3 className="mb-1 font-bold">Education</h3>
                                {(app.applicant_details.education || []).length ? (
                                  <ul className="space-y-1">
                                    {app.applicant_details.education.map((item, index) => <li key={index}>{[item.degreeLevel, item.fieldOfStudy, item.school, item.yearGraduated].filter(Boolean).join(' · ')}</li>)}
                                  </ul>
                                ) : <p className={muted}>Not provided</p>}
                              </div>
                              <div>
                                <h3 className="mb-1 font-bold">Work experience</h3>
                                {(app.applicant_details.experience || []).length ? (
                                  <ul className="space-y-2">
                                    {app.applicant_details.experience.map((item, index) => (
                                      <li key={index}>
                                        <p>{[item.title, item.company, item.startDate, item.endDate].filter(Boolean).join(' · ')}</p>
                                        {(item.responsibilities || []).map((duty, dutyIndex) => <p key={dutyIndex} className={muted}>{duty}</p>)}
                                      </li>
                                    ))}
                                  </ul>
                                ) : <p className={muted}>Not provided</p>}
                              </div>
                              <div>
                                <h3 className="mb-1 font-bold">Qualifications</h3>
                                {(app.applicant_details.qualifications || []).length ? (
                                  <ul className="space-y-1">
                                    {app.applicant_details.qualifications.map((item, index) => <li key={index}>{[item.name, item.organization, item.yearObtained].filter(Boolean).join(' · ')}</li>)}
                                  </ul>
                                ) : <p className={muted}>Not provided</p>}
                              </div>
                              <div>
                                <h3 className="mb-1 font-bold">Skills</h3>
                                <p>{(app.applicant_details.skills || []).join(', ') || 'Not provided'}</p>
                              </div>
                              <div>
                                <h3 className="mb-1 font-bold">Languages</h3>
                                {(app.applicant_details.languages || []).length ? (
                                  <ul className="space-y-1">
                                    {app.applicant_details.languages.map((item, index) => <li key={index}>{[item.language, item.proficiency].filter(Boolean).join(' · ')}</li>)}
                                  </ul>
                                ) : <p className={muted}>Not provided</p>}
                              </div>
                            </div>
                          </div>
                        </section>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {hasMore && !isLoading && <button type="button" disabled={loadingMore}
              onClick={() => loadMoreRef.current?.(applications.length)}
              className="mt-4 w-full rounded-xl border border-[#ea6036]/40 px-4 py-2 text-sm font-semibold text-[#ea6036] hover:bg-[#ea6036]/5 disabled:opacity-50">
              {loadingMore ? 'Loading…' : 'Load more applicants'}
            </button>}
          </div>
        </div>
      </div>

      {previewCandidate && (
        <ProfileModal
          key={previewCandidate.id}
          user={previewCandidate}
          onClose={() => setPreviewCandidate(null)}
          isDarkMode={isDarkMode}
          isRecruiterView={true}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ Shared: save a job (create or edit) */
const saveJob = async ({ mode, jobId, form, draftId }) => {
  const payload = jobWithSkillTags(form);
  const validationError = Object.values(validateJobFields(payload)).find(Boolean);
  if (validationError) return { success: false, message: validationError };
  if (!form.title.trim()) return { success: false, message: 'Job title is required.' };
  if (jobTextOnly(form.description).length > JOB_TEXT_LIMITS.description) {
    return { success: false, message: `Description must be ${JOB_TEXT_LIMITS.description.toLocaleString()} characters or fewer.` };
  }
  if (jobTextOnly(form.requirements).length > JOB_TEXT_LIMITS.requirements) {
    return { success: false, message: `Requirements must be ${JOB_TEXT_LIMITS.requirements.toLocaleString()} characters or fewer.` };
  }
  const salaryMin = form.salary_min === '' || form.salary_min == null ? null : Number(form.salary_min);
  const salaryMax = form.salary_max === '' || form.salary_max == null ? null : Number(form.salary_max);
  if ([salaryMin, salaryMax].some((value) => value !== null && (!Number.isInteger(value) || value < 0))) {
    return { success: false, message: 'Salary must be a whole number of pesos per month.' };
  }
  if (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin) {
    return { success: false, message: 'Maximum salary must be at least the minimum salary.' };
  }
  return apiFetch(mode === 'edit' ? `/api/jobs/${jobId}` : '/api/post-job', {
    method: mode === 'edit' ? 'PUT' : 'POST',
    body: JSON.stringify({ ...payload, draftId }),
  });
};

async function saveListingWithAttachments({ jobId, draftId, isDraft, form, attachmentState, onDraft }) {
  let saved = await saveJob({ mode: jobId ? 'edit' : 'create', jobId, form, draftId });
  if (!saved.success) return saved;
  const id = saved.data.id;
  if (isDraft) onDraft(id);
  if (saved.reused) {
    saved = await saveJob({ mode: 'edit', jobId: id, form });
    if (!saved.success) return saved;
  }

  if (attachmentState.files.some((entry) => entry.status !== 'uploaded')) {
    const uploaded = await attachmentState.uploadAttachments(id, attachmentState.files);
    if (!uploaded.success) {
      return { success: false, message: isDraft
        ? 'Your draft is saved and unpublished. Retry the failed attachments or remove them from the selection.'
        : 'Listing details were saved. Retry the failed attachments or remove them from the selection.' };
    }
  }
  return isDraft ? apiFetch('/api/jobs/' + id + '/publish', { method: 'PATCH' }) : saved;
}

// Bulk import publishes each valid spreadsheet row as an open listing.
const publishImportedJob = (form) => saveJob({ mode: 'create', form });

function ImportJobsButton({ onClick, isDarkMode }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-bold transition-colors ${isDarkMode ? 'border-white/15 text-slate-200 hover:bg-white/5' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17v-6h13M9 11V5h13M3 5h2m-2 6h2m-2 6h2M9 17h13" /></svg>
      Import jobs
    </button>
  );
}

const applicantCountFor = (applicants, jobId) => applicants.filter((a) => a.job_id === jobId).length;
const topMatchFor = (applicants, jobId) => {
  const jobApps = applicants.filter((a) => a.job_id === jobId);
  if (!jobApps.length) return '-';
  return `${Math.round(Math.max(...jobApps.map((a) => a.match_score || 0)))}%`;
};

/* ------------------------------------------------------------------ Dashboard: read-only listings preview */
function JobListingsPreview({ jobs, applicants, onManage, isDarkMode }) {
  const preview = jobs.slice(0, 5);
  return (
    <div className={`rounded-2xl p-6 border transition-colors ${isDarkMode ? 'bg-[#121b27] border-white/5' : 'bg-white border-slate-200 shadow-sm'}`}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className={`text-lg font-serif ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Your job listings</h2>
        {jobs.length > 0 && (
          <button onClick={onManage} className={`text-xs font-bold ${isDarkMode ? 'text-[#ea6036] hover:text-[#ff7a52]' : 'text-[#ea6036] hover:text-[#c84d27]'}`}>
            Manage listings →
          </button>
        )}
      </div>
      {preview.length === 0 ? (
        <p className={`py-8 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>No listings yet. Use “+ Post new job” to publish your first role.</p>
      ) : (
        <>
          {preview.map((job) => (
            <div key={job.id} className={`flex flex-col gap-3 border-b py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${isDarkMode ? 'border-white/5' : 'border-slate-100'}`}>
              <div className="min-w-0">
                <div className={`flex items-center gap-2 truncate text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  {job.title}
                  <Badge positive={job.hiring_status !== 'closed'} isDarkMode={isDarkMode}>{job.hiring_status === 'closed' ? 'closed' : 'open'}</Badge>
                </div>
                <div className={`mt-1 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{formatPostedDate(job.created_at)} - {job.work_type || 'Work type not specified'}</div>
              </div>
              <div className="flex shrink-0 items-center gap-6 text-left sm:text-right">
                <div>
                  <div className={`text-lg font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{applicantCountFor(applicants, job.id)}</div>
                  <div className={`text-[10px] uppercase tracking-wider ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>applicants</div>
                </div>
                <div>
                  <div className={`text-lg font-bold ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-600'}`}>{topMatchFor(applicants, job.id)}</div>
                  <div className={`text-[10px] uppercase tracking-wider ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>top match</div>
                </div>
              </div>
            </div>
          ))}
          {jobs.length > preview.length && (
            <p className={`pt-3 text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Showing {preview.length} of {jobs.length} listings.</p>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Dashboard home */
function Home({ userId, isDarkMode, jobs, setJobs, applicants, onNavigate }) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState(emptyJobForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [pendingJobId, setPendingJobId] = useState(null);
  const [isImportOpen, setIsImportOpen] = useState(false);

  const stats = [
    [jobs.filter((j) => !j.is_archived && (j.hiring_status || 'open') === 'open').length, 'Active listings'],
    [applicants.length, 'Total applicants'],
    [applicants.filter((a) => a.status === 'Applied' || a.status === 'Pending').length, 'Awaiting review'],
    [applicants.filter((a) => a.status === 'Interview').length, 'Interviews scheduled'],
  ];
  const tracking = usePipelineTracking(userId);

  const draftId = useRef(null);
  const openCreate = () => { draftId.current = crypto.randomUUID(); setForm(emptyJobForm); setMessage(null); setPendingJobId(null); setIsFormOpen(true); };
  const closeForm = () => { setIsFormOpen(false); };

  const handleSubmit = async (attachmentState) => {
    setIsSubmitting(true);
    setMessage(null);
    try {
      const result = await saveListingWithAttachments({
        jobId: pendingJobId, draftId: draftId.current, isDraft: true, form,
        attachmentState, onDraft: setPendingJobId,
      });
      if (!result.success) {
        setMessage({ type: 'error', text: result.message });
        return;
      }
      setJobs((current) => [result.data, ...current.filter((job) => job.id !== result.data.id)]);
      setIsFormOpen(false);
      setPendingJobId(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className={`mb-1 text-sm font-semibold ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-600'}`}>Welcome back</div>
          <h1 className={`text-3xl sm:text-4xl font-serif mb-2 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Your hiring workspace</h1>
          <p className={`text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Post roles, review ranked applicants and keep your hiring process moving.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ImportJobsButton onClick={() => setIsImportOpen(true)} isDarkMode={isDarkMode} />
          <button onClick={openCreate} className="rounded-xl px-6 py-2.5 text-sm font-bold text-white bg-[#ea6036] hover:bg-[#d8552e] transition-colors shadow-lg">
            + Post new job
          </button>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(([value, label]) => (
          <div key={label} className={`rounded-2xl p-6 border transition-colors ${isDarkMode ? 'bg-[#121b27] border-white/5' : 'bg-white border-slate-200 shadow-sm'}`}>
            <div className={`text-4xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{value}</div>
            <div className={`mt-2 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{label}</div>
          </div>
        ))}
      </div>

      <PipelineTracking summary={tracking.summary} error={tracking.error} onRetry={tracking.refetch}
        onOpenPipeline={() => onNavigate('pipeline')} isDarkMode={isDarkMode} />

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <JobListingsPreview jobs={jobs} applicants={applicants} onManage={() => onNavigate('jobs')} isDarkMode={isDarkMode} />

        <PipelineActivity summary={tracking.summary} isDarkMode={isDarkMode} />
      </div>

      {isFormOpen && (
        <JobFormModal isDraft mode="create" form={form} setForm={setForm} jobId={pendingJobId} recruiterId={userId} onClose={closeForm} onSubmit={handleSubmit} isSubmitting={isSubmitting} message={message} isDarkMode={isDarkMode} />
      )}
      {isImportOpen && (
        <JobImportModal isDarkMode={isDarkMode} onPublish={publishImportedJob} onClose={() => setIsImportOpen(false)}
          onDone={(published) => setJobs((current) => [...published, ...current.filter((job) => !published.some((item) => item.id === job.id))])} />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ Job Listings page: review, edit, delete */
function JobsPage({ user, isDarkMode, setJobs, applicants, setApplicants }) {
  const [editingJob, setEditingJob] = useState(null);
  const [cloningJob, setCloningJob] = useState(null);
  const [pendingCloneId, setPendingCloneId] = useState(null);
  const [form, setForm] = useState(emptyJobForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  const [reviewJob, setReviewJob] = useState(null);
  const [jobToArchive, setJobToArchive] = useState(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const {
    jobs: visibleJobs,
    statusFilter,
    setStatusFilter,
    isLoading,
    isLoadingMore,
    hasMore,
    totalCount,
    loadMore,
    error,
    clearError,
    pendingJobIds,
    archiveJob,
    restoreJob,
    toggleHiring,
    reload,
  } = useJobListings({ setDashboardJobs: setJobs });

  const fillFromJob = (job) => ({
      title: job.title || '', location: job.location || '', work_type: job.work_type || 'Remote',
      employment_type: job.employment_type || 'Full-time', description: job.description || '', requirements: job.requirements || '',
      required_skills: (job.required_skills || []).join(', '), preferred_skills: (job.preferred_skills || []).join(', '),
      experience_level: job.experience_level || '', job_category: job.job_category || '',
      salary_min: job.salary_min ?? '', salary_max: job.salary_max ?? '',
    });
  const openEdit = (job) => {
    setForm(fillFromJob(job));
    setMessage(null);
    setEditingJob(job);
  };
  const draftId = useRef(null);
  const openClone = (job) => {
    setForm({ ...fillFromJob(job), title: `${job.title} (copy)` });
    setMessage(null);
    draftId.current = crypto.randomUUID();
    setPendingCloneId(null);
    setCloningJob(job);
  };
  const closeForm = () => { setEditingJob(null); setCloningJob(null); setPendingCloneId(null); };

  const handleSubmit = async (attachmentState) => {
    setIsSubmitting(true);
    setMessage(null);
    try {
      const result = await saveListingWithAttachments({
        jobId: editingJob?.id || pendingCloneId,
        draftId: editingJob ? undefined : draftId.current,
        isDraft: !editingJob || editingJob.publication_pending,
        form, attachmentState, onDraft: setPendingCloneId,
      });
      if (!result.success) {
        setMessage({ type: 'error', text: result.message });
        return;
      }
      setJobs((current) => [result.data, ...current.filter((job) => job.id !== result.data.id)]);
      await reload();
      closeForm();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleArchive = async () => {
    if (!jobToArchive) return;
    setIsArchiving(true);
    await archiveJob(jobToArchive.id);
    setIsArchiving(false);
    setJobToArchive(null);
  };

  const handleRestore = async (job) => {
    await restoreJob(job.id);
  };

  return (
    <section>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className={`mb-1 text-sm font-semibold ${isDarkMode ? 'text-[#4fa784]' : 'text-emerald-600'}`}>Job Listings</div>
          <h1 className={`text-3xl sm:text-4xl font-serif mb-2 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Manage your listings</h1>
          <p className={`text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Review applicants, manage hiring status, and archive listings you no longer need.</p>
        </div>
        <ImportJobsButton onClick={() => setIsImportOpen(true)} isDarkMode={isDarkMode} />
      </div>

      {message && !editingJob && <p className="mb-5 text-sm font-medium text-red-500">{message.text}</p>}

      {error && (
        <div role="alert" className={`fixed bottom-5 right-5 z-40 flex max-w-md items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm shadow-xl ${isDarkMode ? 'border-red-900/50 bg-[#36191b] text-red-100' : 'border-red-200 bg-red-50 text-red-700'}`}>
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={clearError} className="rounded px-2 py-1 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500">×</button>
        </div>
      )}

      <div className={`rounded-2xl border p-6 transition-colors ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-white shadow-sm'}`}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h2 className={`text-lg font-serif ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>All listings ({totalCount})</h2>
          <div className={`inline-flex flex-wrap gap-1 rounded-xl p-1 ${isDarkMode ? 'bg-[#0a121c]' : 'bg-slate-100'}`} role="group" aria-label="Filter job listings">
            {JOB_STATUS_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={statusFilter === filter.value}
                onClick={() => setStatusFilter(filter.value)}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036] ${statusFilter === filter.value ? 'bg-[#ea6036] text-white shadow-sm' : (isDarkMode ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900')}`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
        {isLoading ? (
          <p role="status" className={`py-8 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Loading listings…</p>
        ) : error && visibleJobs.length === 0 ? (
          <div className={`py-8 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            <p>Listings could not be loaded.</p>
            <button type="button" onClick={reload} className="mt-2 font-bold text-[#ea6036] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ea6036]">Try again</button>
          </div>
        ) : visibleJobs.length === 0 ? (
          <p className={`py-8 text-center text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>No listings in this view.</p>
        ) : (
          <div className="flex flex-col">
            {visibleJobs.map((job) => (
              <JobListingItem
                key={job.id}
                job={job}
                applicantCount={applicantCountFor(applicants, job.id)}
                topMatch={topMatchFor(applicants, job.id)}
                isDarkMode={isDarkMode}
                isPending={pendingJobIds.includes(job.id)}
                onReview={setReviewJob}
                onEdit={openEdit}
                onClone={openClone}
                onArchive={setJobToArchive}
                onRestore={handleRestore}
                onToggleHiring={toggleHiring}
              />
            ))}
            {hasMore && <button type="button" onClick={loadMore} disabled={isLoadingMore}
              className="mx-auto mt-5 rounded-xl border border-slate-300 px-5 py-2 text-sm font-bold text-[#ea6036] disabled:opacity-50">
              {isLoadingMore ? 'Loading…' : 'Load more listings'}
            </button>}
          </div>
        )}
      </div>

      {isImportOpen && (
        <JobImportModal isDarkMode={isDarkMode} onPublish={publishImportedJob} onClose={() => setIsImportOpen(false)}
          onDone={async (published) => {
            setJobs((current) => [...published, ...current.filter((job) => !published.some((item) => item.id === job.id))]);
            if (published.length) await reload();
          }} />
      )}
      {(editingJob || cloningJob) && (
        <JobFormModal isDraft={!editingJob || editingJob.publication_pending} mode={editingJob ? 'edit' : 'create'} form={form} setForm={setForm} jobId={editingJob?.id || pendingCloneId} recruiterId={user.id} onClose={closeForm} onSubmit={handleSubmit} isSubmitting={isSubmitting} message={message} isDarkMode={isDarkMode} />
      )}
      {jobToArchive && (
        <ConfirmDialog
          title="Confirm archive"
          message="Archive this listing? It will be hidden from candidates but you can restore it anytime. Applicants and data are kept."
          confirmLabel="Archive"
          isDarkMode={isDarkMode}
          isWorking={isArchiving}
          onConfirm={handleArchive}
          onCancel={() => { if (!isArchiving) setJobToArchive(null); }}
        />
      )}
      {reviewJob && (
        <ReviewApplicationsModal job={reviewJob} onClose={() => setReviewJob(null)} isDarkMode={isDarkMode} />
      )}
    </section>
  );
}

export default function RecruiterDashboard() {
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(true);
  const [isDarkMode, setIsDarkMode] = useTheme();
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).get('view') === 'pipeline' ? 'pipeline' : 'home');
  const [user, setUser] = useState(null);
  const [isCompanyProfileOpen, setCompanyProfileOpen] = useState(false);
  const dashboardRequest = useRef(0);
  const [jobs, setJobs] = useState([]);
  const [applicants, setApplicants] = useState([]);

  useEffect(() => {
    getCurrentUser().then((response) => {
      if (!response.success || !response.data) { navigate('/login'); return; }
      if (accountRole(response.data) !== 'recruiter') { navigate('/candidate-dashboard'); return; }
      const metadata = response.data.user_metadata || {};
      const cleanName = (metadata.full_name || response.data.email?.split('@')[0] || 'Recruiter').trim();
      const nameParts = cleanName.split(/\s+/);
      const initials = nameParts.length > 1
        ? `${nameParts[0][0] || ''}${nameParts[nameParts.length - 1][0] || ''}`.toUpperCase()
        : cleanName.substring(0, 2).toUpperCase();
      setUser({ id: response.data.id, role: 'recruiter', name: cleanName,
        email: response.data.email, initials });
      loadDashboardData(response.data.id);
    });
  }, [navigate]);
  const loadDashboardData = async (userId) => {
    const requestId = ++dashboardRequest.current;
    setIsLoading(true);
    try {
      const [jobResult, applicationResult] = await Promise.all([
        supabase.from('job_postings').select('*').eq('recruiter_id', userId)
          .eq('is_archived', false).order('created_at', { ascending: false }),
        supabase.from('applications').select(APPLICATION_SELECT)
          .eq('job_postings.recruiter_id', userId)
          .order('match_score', { ascending: false }),
      ]);
      if (requestId !== dashboardRequest.current) return;
      if (jobResult.error) throw jobResult.error;
      if (applicationResult.error) throw applicationResult.error;
      setJobs(jobResult.data || []);
      setApplicants((applicationResult.data || []).filter((app) => app.status !== 'Withdrawn'));
    } catch (error) {
      if (requestId === dashboardRequest.current) console.error('Recruiter dashboard load error:', error);
    } finally {
      if (requestId === dashboardRequest.current) setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    const response = await logoutUser();
    if (response.success) navigate('/login');
  };

  if (isLoading || !user) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center space-y-4 ${isDarkMode ? 'bg-[#090e15]' : 'bg-slate-50'}`}>
        <svg className="animate-spin h-10 w-10 text-[#ea6036]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-100" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className={`text-sm font-medium animate-pulse ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Loading dashboard...</p>
      </div>
    );
  }

  const content = view === 'locations'
    ? (
      <Suspense fallback={<p className={`text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Loading map…</p>}>
        <LocationAnalyticsPage user={user} isDarkMode={isDarkMode} />
      </Suspense>
    )
    : view === 'pipeline'
    ? <PipelinePage user={user} isDarkMode={isDarkMode} />
    : view === 'jobs'
      ? <JobsPage user={user} isDarkMode={isDarkMode} setJobs={setJobs} applicants={applicants} setApplicants={setApplicants} />
      : <Home userId={user.id} isDarkMode={isDarkMode} jobs={jobs} setJobs={setJobs} applicants={applicants} onNavigate={setView} />;

  return (
    <div className={`min-h-screen font-sans selection:bg-[#ea6036]/30 transition-colors duration-200 ${isDarkMode ? 'bg-[#090e15] text-slate-200' : 'bg-slate-50 text-slate-700'}`}>
      <TopHeader
        user={user}
        isDarkMode={isDarkMode}
        toggleTheme={() => setIsDarkMode(!isDarkMode)}
        openProfile={() => setCompanyProfileOpen(true)}
        logout={handleLogout}
        onNotificationSelect={(notification) => notification?.type === 'new_message' && notification.application_id
          ? navigate(`/messages?application=${notification.application_id}`) : setView('pipeline')}
        onHome={() => { setView('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
      />
      <div className="mx-auto flex max-w-[1400px] min-w-0 flex-col lg:flex-row">
        <Sidebar active={view} onNavigate={setView} isDarkMode={isDarkMode} />
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-11">
          {content}
        </main>
      </div>
      {isCompanyProfileOpen && <CompanyProfileModal user={user} isDarkMode={isDarkMode}
        onClose={() => setCompanyProfileOpen(false)} />}
    </div>
  );
}

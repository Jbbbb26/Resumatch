import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../../supabaseClient.js';
import { apiFetch } from '../../data/services/apiClient';
import { filterResumeSkills } from '../../data/skillFilters';
import { resolveActiveResume } from '../../data/activeResume';
import { normalizeProfileSections, profileValidation } from '../../data/profileValidation';
import { profileCompletion } from '../../data/profileCompletion';
import { PhLocationSelect } from './PhLocationSelect';
import { ProfilePhoto } from './ProfilePhoto';
import { ProfileCompletionMeter } from './ProfileCompletionMeter';
import { cacheCandidateProfile, getCachedCandidateProfile, invalidateCachedCandidateProfile,
  isCandidateProfileCacheFresh, updateCachedCandidateProfile } from '../../data/candidateProfileCache';

const PROFILE_TABS = ['experience', 'education', 'skills'];
const MAX_RESUME_MB = 10;
const draftKey = (userId) => `resumatch:profile-draft:${userId}`;
const readDraft = (userId) => {
  if (!userId) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(draftKey(userId)) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value)
      && Array.isArray(value.experiences) && Array.isArray(value.education)
      && Array.isArray(value.skills) && value.links && typeof value.links === 'object'
      ? value : null;
  } catch { return null; }
};
const clearDraft = (userId) => {
  if (!userId) return;
  try { sessionStorage.removeItem(draftKey(userId)); } catch { /* Storage may be unavailable. */ }
};
const isPdfFile = (file) => file && /\.pdf$/i.test(file.name || '') && (!file.type || file.type === 'application/pdf');

// Normalise a failure from /api/resume (or the network) into what the
// candidate sees: what went wrong, what to do next, and whether retrying helps.
const toParseProblem = (result) => ({
  code: result?.code || 'UNKNOWN',
  message: result?.message || result?.error || 'Something went wrong while reading your resume.',
  nextStep: result?.nextStep || (result?.code
    ? ''
    : 'Your file is saved. Check that you are online and click "Try again".'),
  retryable: result?.retryable ?? true,
});

const RequiredMark = () => <span title="Required" className="font-bold text-red-500">*<span className="sr-only"> required</span></span>;

// FIXED: Added isRecruiterView to the props
// initialSection: the part of the profile to open at (see PROFILE_REQUIREMENTS).
export const ProfileModal = ({ user, onClose, onProfileChanged, isDarkMode = true, isRecruiterView = false, initialSection = null }) => {
  const [initialCache] = useState(() => isRecruiterView ? null : getCachedCandidateProfile(user?.id));
  const [initialDraft] = useState(() => isRecruiterView ? null : readDraft(user?.id));
  const initialProfile = initialCache?.profile;
  const [activeTab, setActiveTab] = useState(PROFILE_TABS.includes(initialSection) ? initialSection : 'experience');
  const [isEditable, setIsEditable] = useState(Boolean(initialDraft));
  const [resumeData, setResumeData] = useState(initialProfile?.resumeData || null);
  // undefined until loaded, or when the database has no photo support yet.
  const [avatarPath, setAvatarPath] = useState(initialProfile?.avatarPath);
  const [originalResumeName, setOriginalResumeName] = useState(initialProfile?.originalResumeName || '');
  
  // File Upload & Parsing States
  const [isUploading, setIsUploading] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const uploadPending = useRef(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [resumeError, setResumeError] = useState('');
  // Why the resume couldn't be read, with the next step: { code, message, nextStep, retryable }.
  const [parseProblem, setParseProblem] = useState(null);
  const [isDownloading, setIsDownloading] = useState(false);
  
  const fileInputRef = useRef(null);
  const localRevisionRef = useRef(0);
  const editingRef = useRef(Boolean(initialDraft));
  const draftRef = useRef(null);
  
  const [phone, setPhone] = useState(initialDraft?.phone ?? initialProfile?.phone ?? '');
  const [location, setLocation] = useState(initialDraft?.location ?? initialProfile?.location ?? '');
  const [headline, setHeadline] = useState(initialDraft?.headline ?? initialProfile?.headline ?? '');
  const [summary, setSummary] = useState(initialDraft?.summary ?? initialProfile?.summary ?? '');
  
  const [experiences, setExperiences] = useState(initialDraft?.experiences ?? initialProfile?.experiences ?? []);
  const [skills, setSkills] = useState(initialDraft?.skills ?? initialProfile?.skills ?? []);
  const [education, setEducation] = useState(initialDraft?.education ?? initialProfile?.education ?? []);
  const [links, setLinks] = useState(initialDraft?.links ?? initialProfile?.links ?? { portfolio: '', linkedin: '', facebook: '', github: '' });
  const [isEditingData, setIsEditingData] = useState(Boolean(initialDraft));
  const [isSavingData, setIsSavingData] = useState(false);
  const [profileErrors, setProfileErrors] = useState({});
  const [isLoadingProfile, setIsLoadingProfile] = useState(!initialProfile);
  const [hasProfileData, setHasProfileData] = useState(Boolean(initialProfile));
  const [profileLoadError, setProfileLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  
  // FIXED: Removed duplicate state declaration. Sets to true if Recruiter opens it.
  const [isPreviewMode, setIsPreviewMode] = useState(isRecruiterView);

  useEffect(() => {
    editingRef.current = isEditable || isEditingData || isUploading || isParsing || isDeleting;
  }, [isEditable, isEditingData, isUploading, isParsing, isDeleting]);

  draftRef.current = isEditable && !isRecruiterView
    ? { phone, location, headline, summary, experiences, skills, education, links } : null;
  useEffect(() => {
    if (!user?.id || isRecruiterView) return undefined;
    const saveDraft = () => {
      if (!draftRef.current) return;
      try { sessionStorage.setItem(draftKey(user.id), JSON.stringify(draftRef.current)); } catch { /* Storage may be unavailable. */ }
    };
    const timer = setInterval(saveDraft, 30_000);
    return () => { clearInterval(timer); saveDraft(); };
  }, [user?.id, isRecruiterView]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!user?.id) {
        setProfileLoadError('This profile is unavailable.');
        setIsLoadingProfile(false);
        return;
      }
      const cached = isRecruiterView ? null : getCachedCandidateProfile(user.id);
      if (!isRecruiterView && reloadKey === 0 && isCandidateProfileCacheFresh(cached)) return;
      setIsLoadingProfile(!cached && !hasProfileData);
      setProfileLoadError('');
      const revisionAtStart = localRevisionRef.current;
      try {
        const { data: saved, error: profileError } = await supabase.from('candidate_profiles')
          .select('*').eq('id', user.id).maybeSingle();
        if (profileError) throw profileError;
        const { file: latestFile, error: resumeError } = await resolveActiveResume(supabase, user.id, saved);
        if (cancelled) return;
        if (resumeError) throw resumeError;
        const parsed = saved?.resume_data || {};
        const sections = normalizeProfileSections({
          links: parsed.links, experience: parsed.experience, education: parsed.education, skills: [],
        });
        const snapshot = {
          resumeData: latestFile ? {
          name: latestFile.name,
          size: ((latestFile.metadata?.size || 0) / (1024 * 1024)).toFixed(2) + ' MB',
          status: 'Uploaded successfully',
          } : null,
          phone: saved?.phone || '',
          location: saved?.location || '',
          headline: parsed.headline || '',
          summary: parsed.summary ?? parsed.professionalSummary ?? saved?.summary ?? '',
          originalResumeName: parsed.originalFileName || '',
          avatarPath: saved?.avatar_path,
          experiences: sections.experience,
          skills: filterResumeSkills(parsed.skills),
          education: sections.education,
          links: sections.links,
        };
        if (revisionAtStart !== localRevisionRef.current) return;
        if (!isRecruiterView) cacheCandidateProfile(user.id, snapshot);
        setResumeData(snapshot.resumeData);
        setOriginalResumeName(snapshot.originalResumeName);
        setAvatarPath(snapshot.avatarPath);
        if (!editingRef.current) {
          setPhone(snapshot.phone);
          setLocation(snapshot.location);
          setHeadline(snapshot.headline);
          setSummary(snapshot.summary);
          setExperiences(snapshot.experiences);
          setSkills(snapshot.skills);
          setEducation(snapshot.education);
          setLinks(snapshot.links);
        }
        setHasProfileData(true);
      } catch (loadError) {
        if (!cancelled) setProfileLoadError(loadError?.message || 'Could not load this profile.');
      } finally {
        if (!cancelled) setIsLoadingProfile(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [user?.id, reloadKey, isRecruiterView]);

  const completion = profileCompletion({ phone, location, hasResume: resumeData, experience: experiences, education, skills });

  // Open the part of the form where a missing item is filled in.
  const [pendingSection, setPendingSection] = useState(initialSection);
  const goToSection = (section) => {
    if (section !== 'resume') { setIsEditable(true); setIsEditingData(true); }
    if (PROFILE_TABS.includes(section)) setActiveTab(section);
    setPendingSection(section);
  };
  useEffect(() => {
    if (!pendingSection || isLoadingProfile || isRecruiterView) return;
    if (pendingSection === initialSection && pendingSection !== 'resume' && !isEditable) { goToSection(pendingSection); return; }
    const isTab = PROFILE_TABS.includes(pendingSection);
    const target = document.getElementById(`profile-section-${isTab ? 'details' : pendingSection}`);
    target?.scrollIntoView({ block: 'center' });
    (target?.querySelector('textarea, input') || target?.querySelector('button'))?.focus({ preventScroll: true });
    setPendingSection(null);
  }, [pendingSection, isLoadingProfile, isEditable, activeTab]);

  const handleFileSelect = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    setPendingFile(null);
    setShowConfirmModal(false);
    if (!file) return;
    if (!isPdfFile(file)) {
      setParseProblem({
        code: 'NOT_PDF', retryable: false,
        message: `"${file.name}" isn't a PDF. Only PDF resumes can be uploaded.`,
        nextStep: 'Open your resume in Word or Google Docs, choose File → Download/Save as → PDF, and upload that file.',
      });
      return;
    }
    if (file.size <= 0 || file.size > MAX_RESUME_MB * 1024 * 1024) {
      setParseProblem({
        code: 'TOO_LARGE', retryable: false,
        message: `"${file.name}" must be larger than 0 bytes and no larger than ${MAX_RESUME_MB} MB.`,
        nextStep: 'Save a smaller PDF (for example, without large images) and upload it again.',
      });
      return;
    }
    setParseProblem(null);
    setPendingFile(file);
    setShowConfirmModal(true);
  };

  const cancelUpload = () => {
    setPendingFile(null);
    setShowConfirmModal(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const confirmUpload = async () => {
    if (!pendingFile || uploadPending.current) return;
    uploadPending.current = true;
    const file = pendingFile;
    setShowConfirmModal(false);
    setIsUploading(true);
    setIsParsing(true);
    setParseProblem(null);
    setResumeError('');
    localRevisionRef.current += 1;
    try {
      const result = await apiFetch('/api/resume', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf', 'X-Resume-Filename': encodeURIComponent(file.name) },
        body: file,
        // The server gives up on the AI after 45 s; this covers a stalled connection.
        timeoutMs: 58_000,
      });
      if (!result.success) {
        if (result.code === 'TIMEOUT') {
          setParseProblem({
            code: 'READER_SLOW', retryable: true,
            message: 'Reading your resume took too long.',
            nextStep: 'Click "Try again". If it keeps happening, upload a smaller PDF or click "Fill in my details manually".',
          });
          return;
        }
        setParseProblem({ ...toParseProblem(result), nextStep: result.nextStep || 'Choose the PDF again to retry.' });
        return;
      }
      setPendingFile(null);
      draftRef.current = null;
      clearDraft(user.id);
      setIsEditable(false);
      setIsEditingData(false);
      invalidateCachedCandidateProfile(user.id);
      onProfileChanged?.();
    } catch (error) {
      setParseProblem(toParseProblem({ message: error.message }));
    } finally {
      uploadPending.current = false;
      editingRef.current = false;
      setIsUploading(false);
      setIsParsing(false);
      setReloadKey((key) => key + 1);
    }
  };

  // Download the resume file straight to the device (no new tab). Uses the
  // storage API, so it keeps working if the resumes bucket is made private.
  const handleDownload = async () => {
    if (!resumeData?.name || isDownloading) return;
    setIsDownloading(true);
    setResumeError('');
    try {
      const { data: blob, error } = await supabase.storage.from('resumes').download(resumeData.name);
      if (error || !blob) throw new Error(error?.message || 'File not found');
      const person = (user?.name || '').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ');
      const extension = (resumeData.name.split('.').pop() || 'pdf').toLowerCase();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = person ? `${person} - Resume.${extension}` : (originalResumeName || 'Resume.pdf');
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      setResumeError(`Could not download the resume: ${error.message}`);
    } finally {
      setIsDownloading(false);
    }
  };

  // Clear the active resume while preserving the files already shared with applications.
  const confirmDeleteResume = async () => {
    if (uploadPending.current) return;
    uploadPending.current = true;
    localRevisionRef.current += 1;
    setIsDeleting(true);
    setResumeError('');

    const { data: cleared, error: updateError } = await supabase
      .from('candidate_profiles')
      .update({
        resume_data: { experience: [], education: [], skills: [], links, activeFile: null },
        skills: null,
        experience: null,
        resume_embedding: null,
        resume_status: null,
        last_synced: null,
      })
      .eq('id', user.id).select('id').maybeSingle();
    uploadPending.current = false;
    if (updateError || !cleared) {
      setResumeError(updateError?.message || 'Could not remove the active resume.');
      setIsDeleting(false);
      return;
    } else {
      updateCachedCandidateProfile(user.id, { resumeData: null, originalResumeName: '', experiences: [], education: [], skills: [] });
    }

    setResumeData(null);
    clearDraft(user.id);
    setOriginalResumeName('');
    setExperiences([]);
    setEducation([]);
    setSkills([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsDeleting(false);
    setShowDeleteModal(false);
    onProfileChanged?.();
  };

  const handleFinalSaveAndClose = async () => {
    if (isSavingData) return;
    const normalized = normalizeProfileSections({ links, experience: experiences, education, skills });
    setLinks(normalized.links);
    setExperiences(normalized.experience);
    setEducation(normalized.education);
    setSkills(normalized.skills);
    const errors = profileValidation(phone, location, normalized.links, normalized.experience, normalized.education, normalized.skills, headline, summary);
    setProfileErrors(errors);
    const firstError = Object.keys(errors).find((key) => errors[key]);
    if (firstError) {
      if (firstError.startsWith('experience_')) setActiveTab('experience');
      else if (firstError.startsWith('education_')) setActiveTab('education');
      else if (firstError === 'skills') setActiveTab('skills');
      else if (!['phone', 'location', 'headline', 'summary'].includes(firstError)) setActiveTab('links');
      return;
    }
    localRevisionRef.current += 1;
    setIsSavingData(true);
    const result = await apiFetch('/api/resume-data', {
      method: 'PUT',
      body: JSON.stringify({ experience: normalized.experience, education: normalized.education, skills: normalized.skills, links: normalized.links, phone, location, headline, summary }),
      timeoutMs: 30_000,
    });
    setIsSavingData(false);
    if (!result?.success) { setResumeError(`Could not save profile: ${result?.message || 'Please try again.'}`); return; }
    setResumeError('');
    draftRef.current = null;
    clearDraft(user.id);
    updateCachedCandidateProfile(user.id, { experiences: normalized.experience, education: normalized.education, skills: normalized.skills, originalResumeName, links: normalized.links, phone, location, headline, summary });
    setIsEditingData(false);
    setIsEditable(false); 
    onProfileChanged?.();
  };

  const handleEduChange = (index, field, value) => {
    const newEdu = [...education];
    newEdu[index][field] = value;
    setEducation(newEdu);
    setProfileErrors((current) => ({ ...current, [`education_${index}_${field}`]: '' }));
  };
  const addEdu = () => setEducation([...education, { degree: '', school: '', year: '' }]);
  const removeEdu = (index) => setEducation(education.filter((_, i) => i !== index));

  const handleExpChange = (index, field, value) => {
    if (field === 'startDate' || field === 'endDate') value = value.replace(/[^\d-]/g, '');
    const newExp = [...experiences];
    newExp[index][field] = value;
    setExperiences(newExp);
    setProfileErrors((current) => ({ ...current, [`experience_${index}_${field}`]: '' }));
  };
  const handleExpResChange = (index, value) => {
    const newExp = [...experiences];
    newExp[index].responsibilities = value.split('\n').filter(res => res.trim() !== '');
    setExperiences(newExp);
    setProfileErrors((current) => ({ ...current, [`experience_${index}_responsibilities`]: '' }));
  };
  const addExp = () => setExperiences([...experiences, { title: '', company: '', startDate: '', endDate: '', responsibilities: [] }]);
  const removeExp = (index) => setExperiences(experiences.filter((_, i) => i !== index));

  const handleSkillsChange = (e) => {
    setSkills(filterResumeSkills(e.target.value.split(',')));
    setProfileErrors((current) => ({ ...current, skills: '' }));
  };

  const handleLinkChange = (field, value) => {
    setLinks({ ...links, [field]: value });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 transition-opacity duration-200 sm:p-6" aria-modal="true">
      <div className={`fixed inset-0 backdrop-blur-md transition-opacity ${isDarkMode ? 'bg-[#04080e]/80' : 'bg-slate-900/30'}`} onClick={onClose}></div>
      <div className={`relative z-10 flex max-h-[calc(100dvh-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl transition-colors duration-200 sm:max-h-[90vh] ${isDarkMode ? 'bg-[#0d1622] border border-[#1b2b3b]' : 'bg-white border border-slate-200'}`}>
        <button onClick={onClose} className={`absolute top-4 right-4 p-2 rounded-full transition-colors z-20 ${isDarkMode ? 'bg-[#121b27] hover:bg-[#1a2636] border border-white/5 text-slate-400 hover:text-white' : 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-500 hover:text-slate-900'}`}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
        </button>
        <div className="min-h-0 space-y-6 overflow-y-auto p-3 sm:p-6 md:p-8">
          {isLoadingProfile ? (
            <div role="status" aria-live="polite" className="space-y-6">
              <p className={`text-sm font-medium ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>Loading candidate profile…</p>
              <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-2xl border p-6 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'}`}>
                <div className="flex items-center gap-5">
                  <div className={`h-20 w-20 shrink-0 rounded-2xl ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                  <div className="w-full max-w-md space-y-3">
                    <div className={`h-6 w-2/3 rounded ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                    <div className={`h-4 w-full rounded ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                    <div className={`h-4 w-1/2 rounded ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                  </div>
                </div>
              </div>
              <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-2xl border p-6 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`h-5 w-1/3 rounded ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                <div className={`mt-5 h-20 rounded-xl ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
              </div>
              <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-2xl border p-6 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`h-10 w-full rounded ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
                <div className={`mt-6 h-44 rounded-xl ${isDarkMode ? 'bg-white/10' : 'bg-slate-200'}`} />
              </div>
            </div>
          ) : profileLoadError && !hasProfileData ? (
            <div role="alert" className={`rounded-2xl border p-6 ${isDarkMode ? 'border-red-900/50 bg-red-950/20 text-red-200' : 'border-red-200 bg-red-50 text-red-800'}`}>
              <p className="text-sm font-bold">Could not load candidate profile</p>
              <p className="mt-1 text-sm">{profileLoadError}</p>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="mt-4 rounded-lg bg-[#ea6036] px-4 py-2 text-sm font-bold text-white hover:bg-[#d8552e]">Try again</button>
            </div>
          ) : <div className="space-y-6 animate-in fade-in duration-200">
          {profileLoadError && <div role="alert" className={`rounded-xl border px-4 py-3 text-sm ${isDarkMode ? 'border-amber-900/50 bg-amber-950/20 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
            Could not refresh this profile. Showing the last loaded data.
            <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="ml-2 font-bold underline">Retry</button>
          </div>}
          <div className={`rounded-2xl p-6 relative transition-colors ${isDarkMode ? 'bg-[#121b27] border border-white/5' : 'bg-slate-50 border border-slate-200'}`}>
            <div className="flex flex-col md:flex-row gap-6 items-start md:items-center">
              <ProfilePhoto userId={user?.id} name={user?.name} initials={user?.initials} path={avatarPath}
                canEdit={!isPreviewMode && !isRecruiterView} isDarkMode={isDarkMode}
                onChange={(path) => { setAvatarPath(path); updateCachedCandidateProfile(user.id, { avatarPath: path }); }} />
              <div className="flex-1 space-y-3">
                <div className="flex items-center gap-3">
                  <h1 className={`text-2xl font-serif font-bold tracking-wide transition-colors ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{user?.name || 'User Profile'}</h1>
                  {isPreviewMode && !isRecruiterView && (
                    <span className="bg-[#ea6036]/20 text-[#ea6036] border border-[#ea6036]/30 text-[10px] px-2.5 py-0.5 rounded-full font-semibold uppercase tracking-wider">
                      Recruiter View Mode
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {isEditable && !isPreviewMode ? (
                    <>
                      <input aria-label="Professional headline" maxLength={150} value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="Professional headline" className={`w-full rounded-lg border px-3 py-2 text-sm ${isDarkMode ? 'border-white/10 bg-[#0a121c] text-white' : 'border-slate-300 bg-white text-slate-900'}`} />
                      {profileErrors.headline && <p role="alert" className="text-xs text-red-500">{profileErrors.headline}</p>}
                      <textarea aria-label="Professional summary" maxLength={1000} rows={3} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="Professional summary" className={`w-full rounded-lg border px-3 py-2 text-sm ${isDarkMode ? 'border-white/10 bg-[#0a121c] text-white' : 'border-slate-300 bg-white text-slate-900'}`} />
                      {profileErrors.summary && <p role="alert" className="text-xs text-red-500">{profileErrors.summary}</p>}
                    </>
                  ) : (
                    <>
                      {headline && <p className={`text-sm font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>{headline}</p>}
                      {summary && <p className={`whitespace-pre-wrap text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{summary}</p>}
                    </>
                  )}
                </div>
                <div className={`flex flex-wrap items-center gap-2 text-xs transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  
                  {/* LOCATION INPUT */}
                  <div id="profile-section-location" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/5 text-slate-200' : 'bg-white border-slate-200 text-slate-700'} ${isEditable && !isPreviewMode ? 'border-white/20 focus-within:border-[#ea6036]' : ''}`}>
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
                    {isEditable && !isPreviewMode ? (
                      <>
                      <RequiredMark />
                      <PhLocationSelect
                        includeRemote
                        ariaLabel="Profile location"
                        invalid={Boolean(profileErrors.location)}
                        describedBy={profileErrors.location ? 'profile-location-error' : undefined}
                        value={location}
                        onChange={setLocation}
                        placeholder="Select city"
                        isDarkMode={isDarkMode}
                        className="w-48"
                        inputClassName={`w-full bg-transparent border-none focus:outline-none text-xs ${isDarkMode ? 'text-slate-200 placeholder:text-slate-600' : 'text-slate-900 placeholder:text-slate-400'}`}
                      />
                      </>
                    ) : (
                      <span>{location || "Add Location"}</span>
                    )}
                  </div>

                  {/* EMAIL DISPLAY */}
                  <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/5 text-slate-200' : 'bg-white border-slate-200 text-slate-700'}`}>
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>
                    <span>{user?.email || "email@example.com"}</span>
                  </div>

                  {/* PHONE INPUT */}
                  <div id="profile-section-phone" className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/5 text-slate-200' : 'bg-white border-slate-200 text-slate-700'} ${isEditable && !isPreviewMode ? 'border-white/20 focus-within:border-[#ea6036]' : ''}`}>
                    <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
                    {isEditable && !isPreviewMode ? (
                      <>
                      <RequiredMark />
                      <input 
                        type="tel" 
                        aria-label="Profile phone number"
                        aria-invalid={Boolean(profileErrors.phone)}
                        aria-describedby={profileErrors.phone ? 'profile-phone-error' : undefined}
                        value={phone} 
                        maxLength={25}
                        onChange={(e) => setPhone(e.target.value)} 
                        placeholder="+63 900 000 0000" 
                        className={`bg-transparent border-none focus:outline-none w-32 text-xs ${isDarkMode ? 'text-slate-200 placeholder:text-slate-600' : 'text-slate-900 placeholder:text-slate-400'}`} 
                      />
                      </>
                    ) : (
                      <span>{phone || "Add Phone Number"}</span>
                    )}
                  </div>
                </div>
                {profileErrors.location && <p id="profile-location-error" role="alert" className="text-xs text-red-500">Location: {profileErrors.location}</p>}
                {profileErrors.phone && <p id="profile-phone-error" role="alert" className="text-xs text-red-500">Phone: {profileErrors.phone}</p>}
                {!isPreviewMode && (
                  <div className={`flex items-center gap-1.5 text-[11px] ${isEditingData ? (isDarkMode ? 'text-amber-300' : 'text-amber-700') : 'text-[#4fa784]'}`}>
                    {!isEditingData && <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>}
                    {isEditingData ? 'Draft saved in this tab every 30 seconds. Select Save Changes to update your profile.' : 'Last synced with AI Today'}
                  </div>
                )}
              </div>

              {!isRecruiterView && (
                <div className="flex items-center gap-3 w-full md:w-auto">
                  <button
                    onClick={() => {
                      setIsPreviewMode(!isPreviewMode);
                    }}
                    className={`flex-1 md:flex-none px-4 py-2 text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 border ${isPreviewMode ? 'bg-[#ea6036] text-white border-transparent' : (isDarkMode ? 'bg-[#1a2636] hover:bg-[#233348] text-slate-300 border-white/5' : 'bg-slate-200 hover:bg-slate-300 text-slate-700 border-slate-300')}`}
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path></svg>
                    {isPreviewMode ? 'Exit Preview' : 'Preview Profile'}
                  </button>
                  {!isPreviewMode && (
                    <button
                      onClick={() => {
                        if (isEditable) {
                          handleFinalSaveAndClose();
                        } else {
                          setIsEditable(true);
                          setIsEditingData(true);
                        }
                      }}
                      disabled={isSavingData}
                      className="flex-1 md:flex-none px-5 py-2 bg-[#ea6036] hover:bg-[#d8552e] text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg flex items-center justify-center gap-2"
                    >
                      {isEditable ? (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
                          {isSavingData ? 'Saving...' : 'Save Changes'}
                        </>
                      ) : (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
                          Edit Profile
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {!isPreviewMode && !isRecruiterView && (
            <div>
              <ProfileCompletionMeter completion={completion} onSelect={goToSection} isDarkMode={isDarkMode} />
              <p className={`mt-2 text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}><RequiredMark /> Required for a complete profile.</p>
            </div>
          )}

          <div id="profile-section-resume" className={`rounded-2xl p-6 transition-colors ${isDarkMode ? 'bg-[#121b27] border border-white/5' : 'bg-slate-50 border border-slate-200'}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className={`text-sm font-bold flex items-center gap-2 transition-colors ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                  <svg className="w-4 h-4 text-[#ea6036]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                  Your Resume {!isPreviewMode && <RequiredMark />}
                </h2>
                <p className={`text-[11px] mt-0.5 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Upload a PDF. ResuMatch reads it with AI to fill in your experience, education and skills.</p>
              </div>
            </div>
            <div className={`rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors ${isDarkMode ? 'bg-[#0a121c] border border-white/5' : 'bg-white border border-slate-200'}`}>
              {resumeData ? (
                <>
                  <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                    <div className={`shrink-0 rounded-lg border p-3 text-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#1a2636] border-white/5' : 'bg-slate-100 border-slate-200'}`}>
                      <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z" clipRule="evenodd"></path></svg>
                    </div>
                    <div className="min-w-0">
                      <h3 className={`mb-1 max-w-full truncate text-sm font-bold transition-colors sm:max-w-xs ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{originalResumeName || 'Resume.pdf'}</h3>
                      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                        <span>{resumeData.size} • {resumeData.status}</span>
                      </div>
                    </div>
                  </div>
                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                    {!isRecruiterView && <button
                      type="button"
                      onClick={handleDownload}
                      disabled={isDownloading || isUploading}
                      className={`flex-1 sm:flex-none px-4 py-2 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors border disabled:opacity-60 disabled:cursor-wait ${isDarkMode ? 'bg-[#1a2636] hover:bg-[#233348] border-white/5 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'}`}
                    >
                      {isDownloading
                        ? <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8h-8z"></path></svg>
                        : <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>}
                      {isDownloading ? 'Downloading…' : 'Download'}
                    </button>}
                    {!isPreviewMode && (
                      <button
                        onClick={() => fileInputRef.current.click()}
                        disabled={isUploading}
                        className={`flex-1 sm:flex-none px-4 py-2 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors border ${isUploading ? (isDarkMode ? 'bg-[#1a2636]/50 cursor-not-allowed text-slate-500' : 'bg-slate-100/50 cursor-not-allowed text-slate-400') : (isDarkMode ? 'bg-[#1a2636] hover:bg-[#233348] border-white/5 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700')}`}
                      >
                        {isUploading ? (
                          <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8h-8z"></path></svg>
                        ) : (
                          <svg className="w-4 h-4 text-[#ea6036]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"></path></svg>
                        )}
                        Replace
                      </button>
                    )}
                    {!isPreviewMode && !isRecruiterView && (
                      <button
                        onClick={() => setShowDeleteModal(true)}
                        disabled={isUploading || isDeleting || isParsing}
                        className={`col-span-2 flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1 ${isDarkMode ? 'border-red-900/50 text-red-400 hover:bg-red-900/20' : 'border-red-200 text-red-600 hover:bg-red-50'}`}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                        Delete Resume
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center w-full py-8 text-center">
                  <p className={`text-sm mb-4 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>No resume uploaded yet.</p>
                  {!isPreviewMode && (
                    <button
                      onClick={() => fileInputRef.current.click()}
                      disabled={isUploading}
                      className="px-5 py-2 bg-[#ea6036] hover:bg-[#d8552e] text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg flex items-center justify-center gap-2"
                    >
                      {isUploading ? 'Uploading...' : 'Upload Resume'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          {resumeError && <p className="-mt-3 text-xs font-medium text-red-500">{resumeError}</p>}
          {parseProblem && !isParsing && !isPreviewMode && (
            <div role="alert" className={`-mt-2 rounded-2xl border p-4 ${isDarkMode ? 'border-amber-900/60 bg-amber-950/20' : 'border-amber-200 bg-amber-50'}`}>
              <div className="flex items-start gap-3">
                <svg className={`mt-0.5 h-5 w-5 shrink-0 ${isDarkMode ? 'text-amber-300' : 'text-amber-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-bold ${isDarkMode ? 'text-amber-200' : 'text-amber-900'}`}>{parseProblem.message}</p>
                  {parseProblem.nextStep && (
                    <p className={`mt-1 text-xs leading-relaxed ${isDarkMode ? 'text-amber-100/80' : 'text-amber-800'}`}>
                      <span className="font-semibold">What to do: </span>{parseProblem.nextStep}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {parseProblem.retryable && pendingFile && (
                      <button type="button" onClick={confirmUpload} disabled={isUploading}
                        className="rounded-lg bg-[#ea6036] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
                        Try again
                      </button>
                    )}
                    <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${isDarkMode ? 'border-white/15 text-slate-200 hover:bg-white/5' : 'border-amber-300 text-amber-900 hover:bg-white'}`}>
                      Upload a different PDF
                    </button>
                    <button type="button" onClick={() => { setIsEditingData(true); setIsEditable(true); setParseProblem(null); }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${isDarkMode ? 'border-white/15 text-slate-200 hover:bg-white/5' : 'border-amber-300 text-amber-900 hover:bg-white'}`}>
                      Fill in my details manually
                    </button>
                    <button type="button" onClick={() => setParseProblem(null)} aria-label="Dismiss message"
                      className={`ml-auto px-2 text-xs font-semibold ${isDarkMode ? 'text-slate-400 hover:text-white' : 'text-amber-800 hover:text-amber-950'}`}>
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <input
            type="file"
            accept=".pdf,application/pdf"
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
          />

          <div className={`rounded-2xl overflow-hidden transition-colors ${isDarkMode ? 'bg-[#121b27] border border-white/5' : 'bg-slate-50 border border-slate-200'}`}>
            <div className={`flex items-center justify-between border-b pr-4 transition-colors ${isDarkMode ? 'border-[#1b2b3b]' : 'border-slate-200'}`}>
              <div className="flex overflow-x-auto hide-scrollbar">
                <button onClick={() => setActiveTab('experience')} className={`flex items-center gap-2 px-5 py-4 text-xs font-semibold transition-colors whitespace-nowrap ${activeTab === 'experience' ? (isDarkMode ? 'text-[#ea6036] border-b-2 border-[#ea6036] bg-white/5' : 'text-[#ea6036] border-b-2 border-[#ea6036] bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100')}`}>
                  Work Experience {!isPreviewMode && <RequiredMark />} {experiences.length > 0 && <span className={`px-2 py-0.5 rounded ml-1 ${isDarkMode ? 'bg-[#1a2636] text-slate-300' : 'bg-slate-200 text-slate-700'}`}>{experiences.length}</span>}
                </button>
                <button onClick={() => setActiveTab('education')} className={`flex items-center gap-2 px-5 py-4 text-xs font-semibold transition-colors whitespace-nowrap ${activeTab === 'education' ? (isDarkMode ? 'text-[#ea6036] border-b-2 border-[#ea6036] bg-white/5' : 'text-[#ea6036] border-b-2 border-[#ea6036] bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100')}`}>
                  Education {!isPreviewMode && <RequiredMark />} {education.length > 0 && <span className={`px-2 py-0.5 rounded ml-1 ${isDarkMode ? 'bg-[#1a2636] text-slate-300' : 'bg-slate-200 text-slate-700'}`}>{education.length}</span>}
                </button>
                <button onClick={() => setActiveTab('skills')} className={`flex items-center gap-2 px-5 py-4 text-xs font-semibold transition-colors whitespace-nowrap ${activeTab === 'skills' ? (isDarkMode ? 'text-[#ea6036] border-b-2 border-[#ea6036] bg-white/5' : 'text-[#ea6036] border-b-2 border-[#ea6036] bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100')}`}>
                  Skills {!isPreviewMode && <RequiredMark />} {skills.length > 0 && <span className="bg-[#1b4332] text-[#4fa784] px-2 py-0.5 rounded ml-1">{skills.length}</span>}
                </button>
                <button onClick={() => setActiveTab('links')} className={`flex items-center gap-2 px-5 py-4 text-xs font-semibold transition-colors whitespace-nowrap ${activeTab === 'links' ? (isDarkMode ? 'text-[#ea6036] border-b-2 border-[#ea6036] bg-white/5' : 'text-[#ea6036] border-b-2 border-[#ea6036] bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100')}`}>
                  Personal & Social Links
                </button>
              </div>
              
              {!isPreviewMode && (
                <div className="flex items-center gap-3">
                  {isSavingData && isEditingData && (
                     <span className={`text-xs flex items-center gap-1.5 animate-pulse transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                       <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
                       Saving...
                     </span>
                  )}
                  <button 
                    onClick={() => {
                      if (isEditingData) handleFinalSaveAndClose();
                      else { setIsEditingData(true); setIsEditable(true); }
                    }}
                    disabled={isSavingData}
                    className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-colors flex items-center gap-2 border ${isEditingData ? 'bg-[#4fa784] hover:bg-[#3d8c6d] text-white border-transparent' : (isDarkMode ? 'bg-[#1a2636] hover:bg-[#233348] text-slate-300 border-white/10' : 'bg-slate-200 hover:bg-slate-300 text-slate-700 border-slate-300')}`}
                  >
                    {isSavingData ? 'Saving...' : isEditingData ? 'Save Changes' : 'Edit Data'}
                  </button>
                </div>
              )}
            </div>

            <div id="profile-section-details" className="p-6 min-h-[300px]">
              {isParsing ? (
                <div className={`flex flex-col items-center justify-center h-full py-16 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <svg className="animate-spin w-10 h-10 mb-4 text-[#ea6036]" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                  </svg>
                  <h3 className={`text-base font-bold mb-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>AI is analyzing your resume</h3>
                  <p className="text-xs">Extracting skills, education, and experience to build your profile...</p>
                </div>
              ) : (
                <>
                  {activeTab === 'experience' && (
                    <div className="space-y-4">
                      {experiences.map((job, index) => (
                        <div key={index} className={`p-5 rounded-xl border transition-colors relative ${isDarkMode ? 'bg-[#0a121c]' : 'bg-white'} ${isEditingData && !isPreviewMode ? (isDarkMode ? 'border-white/20' : 'border-slate-400') : (isDarkMode ? 'border-white/5' : 'border-slate-200')}`}>
                          {isEditingData && !isPreviewMode && (
                            <button onClick={() => removeExp(index)} className="absolute top-4 right-4 text-slate-500 hover:text-red-400">
                               <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                            </button>
                          )}
                          
                          {isEditingData && !isPreviewMode ? (
                            <div className="space-y-3 pr-8">
                              <label className={`block text-xs font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Job title <RequiredMark />
                              <input type="text" value={job.title} onChange={e => handleExpChange(index, 'title', e.target.value)} maxLength={150} placeholder="Job Title" className={`w-full bg-transparent border-b text-sm font-bold focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10 text-white' : 'border-slate-300 text-slate-900'}`} />
                              </label>
                              {profileErrors[`experience_${index}_title`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`experience_${index}_title`]}</p>}
                              <label className={`block text-xs font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Company <RequiredMark />
                              <input type="text" value={job.company} onChange={e => handleExpChange(index, 'company', e.target.value)} maxLength={120} placeholder="Company" className={`w-full bg-transparent border-b text-[#ea6036] text-xs font-semibold focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10' : 'border-slate-300'}`} />
                              </label>
                              {profileErrors[`experience_${index}_company`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`experience_${index}_company`]}</p>}
                              <div className="flex gap-2">
                                <input type="text" inputMode="numeric" aria-label="Start date" value={job.startDate || ''} onChange={e => handleExpChange(index, 'startDate', e.target.value)} maxLength={7} placeholder="Start YYYY or YYYY-MM" aria-invalid={Boolean(profileErrors[`experience_${index}_startDate`])} className={`w-1/2 bg-transparent border-b text-[11px] focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10 text-slate-400' : 'border-slate-300 text-slate-500'}`} />
                                <input type="text" inputMode="numeric" aria-label="End date" value={job.endDate || ''} onChange={e => handleExpChange(index, 'endDate', e.target.value)} maxLength={7} placeholder="End YYYY or YYYY-MM" aria-invalid={Boolean(profileErrors[`experience_${index}_endDate`])} className={`w-1/2 bg-transparent border-b text-[11px] focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10 text-slate-400' : 'border-slate-300 text-slate-500'}`} />
                              </div>
                              {profileErrors[`experience_${index}_startDate`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`experience_${index}_startDate`]}</p>}
                              {profileErrors[`experience_${index}_endDate`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`experience_${index}_endDate`]}</p>}
                              <textarea 
                                value={job.responsibilities?.join('\n')} 
                                onChange={e => handleExpResChange(index, e.target.value)} 
                                maxLength={3000}
                                placeholder="Responsibilities (one per line)" 
                                className={`w-full bg-transparent border rounded-lg p-2 text-xs focus:outline-none focus:border-[#ea6036] mt-2 ${isDarkMode ? 'border-white/10 text-slate-300' : 'border-slate-300 text-slate-700'}`} 
                                rows={4} 
                              />
                              {profileErrors[`experience_${index}_responsibilities`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`experience_${index}_responsibilities`]}</p>}
                            </div>
                          ) : (
                            <>
                              <h4 className={`text-sm font-bold mb-0.5 transition-colors ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{job.title || "Unknown Title"}</h4>
                              <p className="text-[#ea6036] text-xs font-semibold mb-1">{job.company || "Unknown Company"}</p>
                              <p className={`text-[11px] mb-3 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{job.startDate || "Start"} - {job.endDate || "Present"}</p>
                              {job.responsibilities && (
                                <ul className={`text-xs list-disc pl-4 space-y-1.5 transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                                  {job.responsibilities.map((task, i) => <li key={i}>{task}</li>)}
                                </ul>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                      {isEditingData && !isPreviewMode && (
                        <button onClick={addExp} className={`w-full py-3 border border-dashed rounded-xl text-xs transition-colors ${isDarkMode ? 'border-white/20 text-slate-400 hover:text-white hover:bg-white/5' : 'border-slate-300 text-slate-500 hover:text-slate-900 hover:bg-slate-100'}`}>
                          + Add Work Experience
                        </button>
                      )}
                      {!isEditingData && experiences.length === 0 && (
                        <div className={`py-12 flex flex-col items-center justify-center text-center transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          <svg className="w-12 h-12 mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10z"></path></svg>
                          <p className={`text-sm font-semibold mb-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>No experience data found</p>
                          <p className="text-xs">Upload your resume to automatically extract your work history.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'education' && (
                    <div className="space-y-4">
                      {education.map((edu, index) => (
                        <div key={index} className={`p-5 rounded-xl border transition-colors relative ${isDarkMode ? 'bg-[#0a121c]' : 'bg-white'} ${isEditingData && !isPreviewMode ? (isDarkMode ? 'border-white/20' : 'border-slate-400') : (isDarkMode ? 'border-white/5' : 'border-slate-200')}`}>
                          {isEditingData && !isPreviewMode && (
                            <button onClick={() => removeEdu(index)} className="absolute top-4 right-4 text-slate-500 hover:text-red-400">
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                            </button>
                          )}
                          
                          {isEditingData && !isPreviewMode ? (
                            <div className="space-y-3 pr-8">
                              <label className={`block text-xs font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Degree <RequiredMark />
                              <input type="text" value={edu.degree ?? [edu.degreeLevel, edu.fieldOfStudy].filter(Boolean).join(' in ')} onChange={e => handleEduChange(index, 'degree', e.target.value)} maxLength={150} placeholder="Degree / Certificate" className={`w-full bg-transparent border-b text-sm font-bold focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10 text-white' : 'border-slate-300 text-slate-900'}`} />
                              </label>
                              {profileErrors[`education_${index}_degree`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`education_${index}_degree`]}</p>}
                              <label className={`block text-xs font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>School <RequiredMark />
                              <input type="text" value={edu.school} onChange={e => handleEduChange(index, 'school', e.target.value)} maxLength={150} placeholder="School / University" className={`w-full bg-transparent border-b text-[#ea6036] text-xs font-semibold focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10' : 'border-slate-300'}`} />
                              </label>
                              {profileErrors[`education_${index}_school`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`education_${index}_school`]}</p>}
                              <input type="text" value={edu.year} onChange={e => handleEduChange(index, 'year', e.target.value)} maxLength={60} placeholder="Years Attended" className={`w-full bg-transparent border-b text-[11px] focus:outline-none focus:border-[#ea6036] pb-1 ${isDarkMode ? 'border-white/10 text-slate-400' : 'border-slate-300 text-slate-500'}`} />
                              {profileErrors[`education_${index}_year`] && <p role="alert" className="text-xs text-red-500">{profileErrors[`education_${index}_year`]}</p>}
                            </div>
                          ) : (
                            <div className="flex items-start gap-4">
                              <div className={`mt-1 p-2 rounded-lg text-[#ea6036] ${isDarkMode ? 'bg-[#1a2636]' : 'bg-slate-100'}`}>
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 14l9-5-9-5-9 5 9 5z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z"></path></svg>
                              </div>
                              <div className="flex-1">
                                <h4 className={`text-sm font-bold mb-0.5 transition-colors ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{edu.degree || "Degree"}</h4>
                                <p className="text-[#ea6036] text-xs font-semibold mb-1">{edu.school || "School / University"}</p>
                                <p className={`text-[11px] transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{edu.year || "Year"}</p>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                      {isEditingData && !isPreviewMode && (
                        <button onClick={addEdu} className={`w-full py-3 border border-dashed rounded-xl text-xs transition-colors ${isDarkMode ? 'border-white/20 text-slate-400 hover:text-white hover:bg-white/5' : 'border-slate-300 text-slate-500 hover:text-slate-900 hover:bg-slate-100'}`}>
                          + Add Education
                        </button>
                      )}
                      {!isEditingData && education.length === 0 && (
                        <div className={`py-12 flex flex-col items-center justify-center text-center transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          <svg className="w-12 h-12 mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M12 14l9-5-9-5-9 5 9 5z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z"></path></svg>
                          <p className={`text-sm font-semibold mb-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>No education data found</p>
                          <p className="text-xs">Upload your resume to automatically extract your education.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'skills' && (
                    <div>
                      {isEditingData && !isPreviewMode ? (
                        <div>
                          <p className={`text-xs mb-2 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Separate skills with a comma</p>
                          <textarea 
                            value={skills.join(', ')} 
                            onChange={handleSkillsChange}
                            maxLength={1500}
                            className={`w-full border rounded-xl p-4 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/20 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`} 
                            rows={6}
                          />
                          {profileErrors.skills && <p role="alert" className="mt-1 text-xs text-red-500">{profileErrors.skills}</p>}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {skills.length > 0 ? skills.map((skill, index) => (
                            <span key={index} className={`px-3 py-1.5 border text-xs font-medium rounded-lg transition-colors ${isDarkMode ? 'bg-[#1a2636] border-white/10 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'}`}>
                              {skill}
                            </span>
                          )) : (
                            <div className={`py-12 flex flex-col items-center justify-center text-center w-full transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                              <svg className="w-12 h-12 mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"></path></svg>
                              <p className={`text-sm font-semibold mb-1 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>No skills found</p>
                              <p className="text-xs">Upload your resume to automatically extract your skills.</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'links' && (
                    <div className="space-y-6">
                      <div>
                        <h3 className={`text-sm font-bold transition-colors ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Portfolio & External Proof of Work</h3>
                        <p className={`text-[11px] mt-1 transition-colors ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Recruiters and hiring managers spend an average of 3.4 minutes on candidate live links.</p>
                      </div>
                      {isEditingData && !isPreviewMode ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Personal Portfolio / Website</label>
                            <input type="url" value={links.portfolio || ''} onChange={e => handleLinkChange('portfolio', e.target.value)} placeholder="https://..." className={`w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/10 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
                            {profileErrors.portfolio && <p className="text-xs text-red-500">{profileErrors.portfolio}</p>}
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>LinkedIn Profile</label>
                            <input type="url" value={links.linkedin || ''} onChange={e => handleLinkChange('linkedin', e.target.value)} placeholder="https://linkedin.com/in/..." className={`w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/10 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
                            {profileErrors.linkedin && <p className="text-xs text-red-500">{profileErrors.linkedin}</p>}
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Facebook Profile</label>
                            <input type="url" value={links.facebook || ''} onChange={e => handleLinkChange('facebook', e.target.value)} placeholder="https://facebook.com/..." className={`w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/10 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
                            {profileErrors.facebook && <p className="text-xs text-red-500">{profileErrors.facebook}</p>}
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>GitHub</label>
                            <input type="url" value={links.github || ''} onChange={e => handleLinkChange('github', e.target.value)} placeholder="https://github.com/..." className={`w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/10 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
                            {profileErrors.github && <p className="text-xs text-red-500">{profileErrors.github}</p>}
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Personal Portfolio / Case Studies URL</label>
                            <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all">
                              <svg className={`w-4 h-4 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"></path></svg>
                              {links.portfolio ? <a href={links.portfolio} target="_blank" rel="noreferrer" className={`text-sm hover:text-[#ea6036] transition-colors truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{links.portfolio}</a> : <span className={`text-sm ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Not provided</span>}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>LinkedIn Profile</label>
                            <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all">
                              <svg className={`w-4 h-4 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"></path></svg>
                              {links.linkedin ? <a href={links.linkedin} target="_blank" rel="noreferrer" className={`text-sm hover:text-[#ea6036] transition-colors truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{links.linkedin}</a> : <span className={`text-sm ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Not provided</span>}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>Facebook Profile</label>
                            <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all">
                              <svg className={`w-4 h-4 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18 2h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 011-1h3z"></path></svg>
                              {links.facebook ? <a href={links.facebook} target="_blank" rel="noreferrer" className={`text-sm hover:text-[#ea6036] transition-colors truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{links.facebook}</a> : <span className={`text-sm ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Not provided</span>}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <label className={`text-xs font-semibold transition-colors ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>GitHub / Code Repositories</label>
                            <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all">
                              <svg className={`w-4 h-4 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"></path></svg>
                              {links.github ? <a href={links.github} target="_blank" rel="noreferrer" className={`text-sm hover:text-[#ea6036] transition-colors truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{links.github}</a> : <span className={`text-sm ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Not provided</span>}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          </div>}
        </div>
      </div>

      {showConfirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className={`absolute inset-0 backdrop-blur-sm transition-opacity ${isDarkMode ? 'bg-[#04080e]/90' : 'bg-slate-900/50'}`} onClick={cancelUpload}></div>
          <div className={`relative w-full max-w-sm p-6 rounded-2xl shadow-2xl z-10 animate-in zoom-in-95 duration-200 ${isDarkMode ? 'bg-[#0d1622] border border-[#1b2b3b]' : 'bg-white border border-slate-200'}`}>
            <h3 className={`text-lg font-bold mb-2 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Upload Resume?</h3>
            <p className={`text-sm mb-6 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Are you sure you want to upload <span className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>{pendingFile?.name}</span>? Your profile will update after the PDF is read successfully.
            </p>
            <div className="flex gap-3 justify-end">
              <button 
                onClick={cancelUpload}
                className={`px-4 py-2 text-sm font-semibold rounded-xl border transition-colors ${isDarkMode ? 'bg-transparent border-white/10 text-slate-300 hover:bg-white/5' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'}`}
              >
                Cancel
              </button>
              <button 
                onClick={confirmUpload}
                className="px-5 py-2 text-sm font-bold rounded-xl bg-[#ea6036] hover:bg-[#d8552e] text-white shadow-md transition-all active:scale-95"
              >
                Yes, Upload
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className={`absolute inset-0 backdrop-blur-sm transition-opacity ${isDarkMode ? 'bg-[#04080e]/90' : 'bg-slate-900/50'}`} onClick={() => !isDeleting && setShowDeleteModal(false)}></div>
          <div className={`relative w-full max-w-sm p-6 rounded-2xl shadow-2xl z-10 ${isDarkMode ? 'bg-[#0d1622] border border-[#1b2b3b]' : 'bg-white border border-slate-200'}`}>
            <h3 className={`text-lg font-bold mb-2 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Delete Resume?</h3>
            <p className={`text-sm mb-6 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              This removes <span className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>{originalResumeName || 'Resume.pdf'}</span> from your active profile and clears its extracted experience, education and skills. Applications that already used this PDF retain their reference. Your job recommendations will be empty until you upload a new resume.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className={`px-4 py-2 text-sm font-semibold rounded-xl border transition-colors ${isDarkMode ? 'bg-transparent border-white/10 text-slate-300 hover:bg-white/5' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'}`}
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteResume}
                disabled={isDeleting}
                className="px-5 py-2 text-sm font-bold rounded-xl bg-red-600 hover:bg-red-700 text-white shadow-md transition-all disabled:opacity-60"
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

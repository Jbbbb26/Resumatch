import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../../supabaseClient.js';
import { ShareButton, companyShareUrl } from './ShareButton';
import { jobTextOnly } from '../../data/services/jobText';
import { PhLocationSelect } from './PhLocationSelect';
import { validateLocation, validateOptionalText, validateRequiredText, validateWebUrl } from '../../data/validation';
import {
  ALLOWED_IMAGE_TYPES, MAX_GALLERY_PHOTOS, MAX_LOGO_BYTES, MAX_PHOTO_BYTES, addGalleryPhotos, galleryFrom, validateImage,
  removeCompanyLogo, removeGalleryPhoto, reorderGalleryPhotos, uploadCompanyLogo,
} from '../../data/services/companyMedia';

const validCompanyWebsite = (value) => {
  if (!value || !value.trim()) return '';
  return validateWebUrl(value, 'Website') ? null : value.trim();
};

export const CompanyProfileModal = ({ user, onClose, isDarkMode = true }) => {
  const companyId = user?.id;
  const [activeTab, setActiveTab] = useState('about');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [jobs, setJobs] = useState([]);
  
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [profileSuccess, setProfileSuccess] = useState('');
  const [companyExists, setCompanyExists] = useState(false);
  const [companyData, setCompanyData] = useState({
    companyName: '', website: '', industry: '', size: '', location: '', description: ''
  });
  // Logo and gallery are saved immediately when uploaded (not with "Save Details").
  const [logo, setLogo] = useState({ url: null, path: null });
  const [gallery, setGallery] = useState([]);
  const [mediaBusy, setMediaBusy] = useState(null); // 'logo' | 'gallery' | null
  const [mediaError, setMediaError] = useState('');
  const [mediaMessage, setMediaMessage] = useState('');
  const logoInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  // Load saved company details every time the recruiter opens this modal.
  useEffect(() => {
    let active = true;
    const fetchCompany = async () => {
      if (!companyId) { if (active) setIsLoadingProfile(false); return; }
      setIsLoadingProfile(true);
      setProfileError('');
      const { data, error } = await supabase
        .from('employers')
        .select('id, companyName, website, industry, size, location, description, logo_url, logo_path, gallery_photos')
        .eq('id', companyId)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setProfileError(`Could not load company profile: ${error.message}`);
      } else {
        setCompanyExists(Boolean(data));
        setCompanyData({
          companyName: data?.companyName || user?.name || '',
          website: data?.website || '',
          industry: data?.industry || '',
          size: data?.size || '',
          location: data?.location || '',
          description: data?.description || ''
        });
        setLogo({ url: data?.logo_url || null, path: data?.logo_path || null });
        setGallery(galleryFrom(data?.gallery_photos));
      }
      setIsLoadingProfile(false);
    };
    fetchCompany();
    return () => { active = false; };
  }, [companyId, user?.name]);

  useEffect(() => {
    const fetchJobs = async () => {
      if (!companyId) return;
      const { data } = await supabase
        .from('job_postings')
        .select('*')
        .eq('recruiter_id', companyId)
        .eq('is_archived', false)
        .eq('hiring_status', 'open')
        .order('created_at', { ascending: false });
      if (data) setJobs(data);
    };
    fetchJobs();
  }, [companyId]);


  const handleSave = async () => {
    if (!companyId) { setProfileError('Please sign in again before saving.'); return; }
    const errors = {
      companyName: validateRequiredText(companyData.companyName, 'Company name', 120),
      website: validateWebUrl(companyData.website, 'Website'),
      industry: validateOptionalText(companyData.industry, 'Industry', 100),
      size: validateOptionalText(companyData.size, 'Company size', 50),
      location: validateLocation(companyData.location, 'Primary location'),
      description: validateOptionalText(companyData.description, 'Description', 2000),
    };
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) return;
    const website = validCompanyWebsite(companyData.website);
    const details = {
      companyName: companyData.companyName.trim(),
      website,
      industry: companyData.industry.trim(),
      size: companyData.size.trim(),
      location: companyData.location.trim(),
      description: companyData.description.trim(),
    };
    setIsSaving(true);
    setProfileError('');
    setProfileSuccess('');
    try {
      // The employer row normally exists from login/sign-up. Insert it if missing.
      // Only the currently signed-in employer's ID is used.
      const request = companyExists
        ? supabase.from('employers').update(details).eq('id', companyId)
        : supabase.from('employers').insert({ id: companyId, email: user.email, ...details });
      const { data, error } = await request
        .select('id, companyName, website, industry, size, location, description')
        .single();
      if (error) throw error;
      setCompanyExists(true);
      setCompanyData({
        companyName: data.companyName || '', website: data.website || '',
        industry: data.industry || '', size: data.size || '',
        location: data.location || '', description: data.description || ''
      });
      setIsEditing(false);
      setProfileSuccess('Company profile saved successfully.');
    } catch (error) {
      setProfileError(`Could not save company profile: ${error.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  // ---------------------------------------------------------------- logo + gallery
  const mediaUser = { id: companyId, email: user?.email, name: companyData.companyName || user?.name };
  const applyMediaRow = (row) => {
    setCompanyExists(true);
    setLogo({ url: row?.logo_url || null, path: row?.logo_path || null });
    setGallery(galleryFrom(row?.gallery_photos));
  };
  const runMedia = async (kind, action, successText) => {
    if (!companyId) { setMediaError('Please sign in again.'); return; }
    setMediaBusy(kind);
    setMediaError('');
    setMediaMessage('');
    try {
      const result = await action();
      applyMediaRow(result?.row || result);
      setMediaMessage(typeof successText === 'function' ? successText(result) : successText);
    } catch (error) {
      setMediaError(error.message || 'Something went wrong. Please try again.');
    } finally {
      setMediaBusy(null);
    }
  };
  const handleLogoFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = validateImage(file, MAX_LOGO_BYTES);
    if (problem) { setMediaError(problem); return; }
    runMedia('logo', () => uploadCompanyLogo(mediaUser, file, { exists: companyExists, previousPath: logo.path }), 'Logo updated.');
  };
  const handleRemoveLogo = () => runMedia('logo', () => removeCompanyLogo(mediaUser, { exists: companyExists, previousPath: logo.path }), 'Logo removed.');
  const handleGalleryFiles = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const problem = files.map((file) => validateImage(file, MAX_PHOTO_BYTES)).find(Boolean);
    if (problem) { setMediaError(problem); return; }
    runMedia('gallery', () => addGalleryPhotos(mediaUser, files, { exists: companyExists, current: gallery }), (result) => (
      result?.skipped ? `Added ${files.length - result.skipped} photo(s). ${result.skipped} skipped: the limit is ${MAX_GALLERY_PHOTOS}.` : 'Photos added.'
    ));
  };
  const handleRemovePhoto = (photo) => runMedia('gallery', () => removeGalleryPhoto(mediaUser, photo, { exists: companyExists, current: gallery }), 'Photo removed.');
  const handleMovePhoto = (from, to) => runMedia('gallery',
    () => reorderGalleryPhotos(mediaUser, from, to, { exists: companyExists, current: gallery }),
    'Photo order updated.');

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) onClose();
  };

  const updateField = (field, value) => {
    setCompanyData(prev => ({ ...prev, [field]: value }));
    setFieldErrors(prev => ({ ...prev, [field]: '' }));
  };

  const inputClass = `w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#ea6036] transition-colors ${isDarkMode ? 'bg-[#0a121c] border-white/10 text-white' : 'bg-white border-slate-300 text-slate-900'}`;
  const labelClass = `text-xs font-bold uppercase tracking-wider mb-1.5 block ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 transition-opacity duration-200 sm:p-6" aria-modal="true">
      <div className={`fixed inset-0 backdrop-blur-md transition-opacity ${isDarkMode ? 'bg-[#04080e]/80' : 'bg-slate-900/30'}`} onClick={handleOverlayClick}></div>
      
      <div className={`relative z-10 flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl transition-colors duration-200 sm:max-h-[90vh] ${isDarkMode ? 'bg-[#0d1622] border border-[#1b2b3b]' : 'bg-white border border-slate-200'}`}>
        
        {/* Header Section */}
        <div className={`border-b p-4 sm:p-8 ${isDarkMode ? 'border-white/5 bg-[#121b27]' : 'border-slate-200 bg-slate-50'}`}>
          <button onClick={onClose} className={`absolute top-4 right-4 p-2 rounded-full transition-colors z-20 ${isDarkMode ? 'hover:bg-white/10 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
          
          <div className="flex min-w-0 items-start gap-3 pr-8 sm:items-center sm:gap-5 sm:pr-0">
            <div className={`relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-xl font-bold shadow-sm transition-colors sm:h-16 sm:w-16 sm:text-2xl ${isDarkMode ? 'bg-[#0a121c] border border-white/10 text-white' : 'bg-white border border-slate-200 text-slate-900'}`}>
              {(companyData.companyName || user?.name || 'CO').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()}
              {logo.url && <img src={logo.url} alt="Company logo" className="absolute inset-0 h-full w-full bg-white object-contain p-1" />}
              {mediaBusy === 'logo' && <span className="absolute inset-0 flex items-center justify-center bg-black/50"><span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" /></span>}
            </div>
            <div className="min-w-0">
              <h1 className={`break-words font-serif text-xl font-bold sm:text-2xl ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                {companyData.companyName || user?.name || 'Company Workspace'}
              </h1>
              <p className={`mt-1.5 text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Company profile
                {companyId && <> · <a href={`/companies/${encodeURIComponent(companyId)}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#ea6036] hover:underline">View public page</a>
                  {' · '}
                  <ShareButton url={companyShareUrl(companyId)} title={`${companyData.companyName || 'Our company'} on ResuMatch`}
                    text={`See ${companyData.companyName || 'our company'}'s profile and open jobs on ResuMatch.`} label="Share page"
                    isDarkMode={isDarkMode} className="align-middle font-semibold text-[#ea6036] hover:underline" /></>}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input ref={logoInputRef} type="file" accept={ALLOWED_IMAGE_TYPES.join(',')} className="hidden" onChange={handleLogoFile} />
                <button type="button" onClick={() => logoInputRef.current?.click()} disabled={Boolean(mediaBusy) || isLoadingProfile}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-60 ${isDarkMode ? 'border-white/10 text-slate-200 hover:bg-white/5' : 'border-slate-300 text-slate-700 hover:bg-white'}`}>
                  {mediaBusy === 'logo' ? 'Uploading…' : logo.url ? 'Change logo' : 'Upload logo'}
                </button>
                {logo.url && (
                  <button type="button" onClick={handleRemoveLogo} disabled={Boolean(mediaBusy)} className="text-xs font-semibold text-red-500 hover:underline disabled:opacity-60">Remove</button>
                )}
                <span className={`text-[11px] ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>Square image, up to 2 MB</span>
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className={`flex items-center gap-6 border-b px-4 transition-colors sm:px-8 ${isDarkMode ? 'border-[#1b2b3b]' : 'border-slate-200'}`}>
          {['about', 'jobs'].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`py-4 text-sm font-bold capitalize border-b-2 transition-colors ${activeTab === tab ? 'border-[#ea6036] text-[#ea6036]' : `border-transparent ${isDarkMode ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'}`}`}
            >
              {tab} {tab === 'jobs' && <span className={`ml-1.5 px-2 py-0.5 rounded-full text-[10px] ${activeTab === 'jobs' ? 'bg-[#ea6036]/10' : (isDarkMode ? 'bg-white/10' : 'bg-slate-100')}`}>{jobs.length}</span>}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
          
          {isLoadingProfile && <p role="status" className="mb-4 text-sm text-slate-500">Loading saved company details...</p>}
          {profileError && <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">{profileError}</p>}
          {profileSuccess && <p role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{profileSuccess}</p>}
          {mediaError && <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">{mediaError}</p>}
          {mediaMessage && <p role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{mediaMessage}</p>}

          {/* ABOUT TAB */}
          {activeTab === 'about' && (
            <div className="space-y-8 animate-in fade-in duration-300">
              <div className="flex items-center justify-between">
                <h2 className={`text-xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Company overview</h2>
                <button
                  onClick={() => { if (isEditing) handleSave(); else { setProfileError(''); setProfileSuccess(''); setIsEditing(true); } }}
                  disabled={isSaving || isLoadingProfile}
                  className={`px-5 py-2 text-xs font-bold rounded-xl transition-all shadow-sm flex items-center gap-2 ${isEditing ? 'bg-[#4fa784] hover:bg-[#3d8c6d] text-white' : `border ${isDarkMode ? 'bg-[#1a2636] hover:bg-[#233348] border-white/10 text-slate-300' : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'}`}`}
                >
                  {isSaving ? 'Saving...' : isEditing ? 'Save Details' : 'Edit Profile'}
                </button>
              </div>

              {isEditing ? (
                <div className="grid gap-6 sm:grid-cols-2">
                  <div><label className={labelClass}>Company Name</label><input value={companyData.companyName} onChange={e => updateField('companyName', e.target.value)} required maxLength={120} className={inputClass} />{fieldErrors.companyName && <p className="mt-1 text-xs text-red-500">{fieldErrors.companyName}</p>}</div>
                  <div><label className={labelClass}>Website</label><input type="url" value={companyData.website} onChange={e => updateField('website', e.target.value)} placeholder="https://example.com" maxLength={2048} aria-invalid={Boolean(fieldErrors.website)} className={inputClass} />{fieldErrors.website && <p role="alert" className="mt-1 text-xs text-red-500">{fieldErrors.website}</p>}</div>
                  <div><label className={labelClass}>Industry</label><input value={companyData.industry} onChange={e => updateField('industry', e.target.value)} maxLength={100} className={inputClass} />{fieldErrors.industry && <p className="mt-1 text-xs text-red-500">{fieldErrors.industry}</p>}</div>
                  <div><label className={labelClass}>Company Size</label><input value={companyData.size} onChange={e => updateField('size', e.target.value)} maxLength={50} placeholder="e.g. 51-100" className={inputClass} />{fieldErrors.size && <p className="mt-1 text-xs text-red-500">{fieldErrors.size}</p>}</div>
                  <div><label className={labelClass}>Primary Location</label><PhLocationSelect value={companyData.location || ''} onChange={(value) => updateField('location', value)} ariaLabel="Primary location" placeholder="Select a city or province" isDarkMode={isDarkMode} invalid={Boolean(fieldErrors.location)} inputClassName={`w-full ${inputClass}`} />{fieldErrors.location && <p role="alert" className="mt-1 text-xs text-red-500">{fieldErrors.location}</p>}</div>
                  <div className="sm:col-span-2"><label className={labelClass}>About the Company</label><textarea rows="5" value={companyData.description} onChange={e => updateField('description', e.target.value)} maxLength={2000} className={`resize-none ${inputClass}`} />{fieldErrors.description && <p className="mt-1 text-xs text-red-500">{fieldErrors.description}</p>}</div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-y-4 gap-x-8">
                    <div className="sm:col-span-1 text-sm font-bold text-slate-500">Website</div>
                    <div className={`sm:col-span-2 text-sm font-medium ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{validCompanyWebsite(companyData.website) ? <a href={validCompanyWebsite(companyData.website)} target="_blank" rel="noopener noreferrer" className="text-indigo-500 hover:underline">{companyData.website}</a> : 'Not provided'}</div>
                    
                    <div className="sm:col-span-1 text-sm font-bold text-slate-500">Industry</div>
                    <div className={`sm:col-span-2 text-sm font-medium ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{companyData.industry || '-'}</div>
                    
                    <div className="sm:col-span-1 text-sm font-bold text-slate-500">Company size</div>
                    <div className={`sm:col-span-2 text-sm font-medium ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{companyData.size || '-'}</div>
                    
                    <div className="sm:col-span-1 text-sm font-bold text-slate-500">Primary location</div>
                    <div className={`sm:col-span-2 text-sm font-medium ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{companyData.location || '-'}</div>
                  </div>
                  
                  <div className={`pt-6 border-t leading-relaxed text-sm ${isDarkMode ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                    {companyData.description || 'No description provided.'}
                  </div>
                </div>
              )}

              <section className={`pt-8 border-t ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`} aria-labelledby="company-gallery-title">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 id="company-gallery-title" className={`text-xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                      Company photos <span className={`ml-1 text-sm font-sans font-semibold ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>{gallery.length}/{MAX_GALLERY_PHOTOS}</span>
                    </h2>
                    <p className={`mt-1 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>Shown under "At a glance" on your public company page. JPG, PNG, WebP or GIF, up to 5 MB each.</p>
                  </div>
                  <input ref={galleryInputRef} type="file" multiple accept={ALLOWED_IMAGE_TYPES.join(',')} className="hidden" onChange={handleGalleryFiles} />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {gallery.map((photo, index) => (
                    <div key={photo.url} className={`group relative aspect-square overflow-hidden rounded-xl border ${isDarkMode ? 'border-white/10 bg-[#0a121c]' : 'border-slate-200 bg-slate-50'}`}>
                      <img src={photo.url} alt={`Company photo ${index + 1}`} className="h-full w-full object-cover" loading="lazy" />
                      <div className="absolute bottom-1.5 left-1.5 flex gap-1">
                        <button type="button" onClick={() => handleMovePhoto(index, index - 1)} disabled={Boolean(mediaBusy) || index === 0}
                          aria-label={`Move photo ${index + 1} left`} className="rounded-md bg-black/70 px-2 py-1 text-xs font-bold text-white disabled:opacity-40">←</button>
                        <button type="button" onClick={() => handleMovePhoto(index, index + 1)} disabled={Boolean(mediaBusy) || index === gallery.length - 1}
                          aria-label={`Move photo ${index + 1} right`} className="rounded-md bg-black/70 px-2 py-1 text-xs font-bold text-white disabled:opacity-40">→</button>
                      </div>
                      <button type="button" onClick={() => handleRemovePhoto(photo)} disabled={Boolean(mediaBusy)} aria-label={`Remove photo ${index + 1}`}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-100 transition-opacity hover:bg-red-600 disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100">
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  ))}
                  {gallery.length < MAX_GALLERY_PHOTOS && (
                    <button type="button" onClick={() => galleryInputRef.current?.click()} disabled={Boolean(mediaBusy) || isLoadingProfile}
                      className={`flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed text-xs font-bold transition-colors disabled:opacity-60 ${isDarkMode ? 'border-white/15 text-slate-400 hover:border-[#ea6036] hover:text-white' : 'border-slate-300 text-slate-500 hover:border-[#ea6036] hover:text-[#ea6036]'}`}>
                      {mediaBusy === 'gallery'
                        ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current/30 border-t-current" />
                        : <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" /></svg>}
                      {mediaBusy === 'gallery' ? 'Uploading…' : 'Add photos'}
                    </button>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* JOBS TAB */}
          {activeTab === 'jobs' && (
            <div className="animate-in fade-in duration-300">
               <h2 className={`mb-6 text-xl font-serif font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Active Roles</h2>
               
               <div className="grid gap-4 sm:grid-cols-2">
                 {jobs.length === 0 ? (
                   <div className={`sm:col-span-2 py-10 text-center rounded-xl border ${isDarkMode ? 'bg-[#121b27] border-white/5 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                     <p className="text-sm">No active jobs posted yet.</p>
                   </div>
                 ) : jobs.map((job) => (
                   <div key={job.id} className={`p-5 rounded-2xl border transition-all ${isDarkMode ? 'bg-[#121b27] border-white/10 hover:border-white/20' : 'bg-white border-slate-200 hover:shadow-md'}`}>
                     <div className="flex justify-between items-start mb-3">
                       <div>
                         <h3 className={`font-bold text-base ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{job.title}</h3>
                         <p className={`text-xs mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{companyData.companyName || user?.name} • {job.location}</p>
                       </div>
                     </div>
                     <p className={`text-xs line-clamp-2 leading-relaxed mb-4 ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                       {jobTextOnly(job.description)}
                     </p>
                     <div className={`flex items-center justify-between text-[11px] font-medium ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                       <span>Posted {new Date(job.created_at).toLocaleDateString()}</span>
                       <span className={`px-2 py-1 rounded-md ${isDarkMode ? 'bg-white/5' : 'bg-slate-100'}`}>{job.work_type}</span>
                     </div>
                   </div>
                 ))}
               </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

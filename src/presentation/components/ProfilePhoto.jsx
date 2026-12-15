import React, { useEffect, useRef, useState } from 'react';
import { PROFILE_PHOTO_ACCEPT, profilePhotoUrl, removeProfilePhoto, uploadProfilePhoto } from '../../data/services/profilePhoto';

/** Candidate photo, or their initials. `path` is undefined when photos are unavailable. */
export function ProfilePhoto({ userId, name, initials, path, onChange, canEdit, isDarkMode }) {
  const inputRef = useRef(null);
  const [url, setUrl] = useState('');
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setUrl('');
    profilePhotoUrl(path).then((signedUrl) => { if (active) setUrl(signedUrl); }).catch(() => {});
    return () => { active = false; };
  }, [path]);

  const run = async (action) => {
    setIsWorking(true);
    setError('');
    try { onChange(await action()); }
    catch (actionError) { setError(actionError.message); }
    finally { setIsWorking(false); }
  };
  const choose = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) run(() => uploadProfilePhoto(userId, file, path, name));
  };
  const remove = () => run(async () => { await removeProfilePhoto(userId, path); return null; });

  return (
    <div className="flex w-24 shrink-0 flex-col items-center gap-2">
      <div className={`flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl text-2xl font-serif text-[#ea6036] shadow-inner transition-colors ${isDarkMode ? 'bg-[#0a121c] border border-white/10' : 'bg-white border border-slate-200'}`}>
        {url
          ? <img src={url} alt={name ? `${name}'s profile photo` : 'Profile photo'} className="h-full w-full object-cover" onError={() => setUrl('')} />
          : initials || 'DP'}
      </div>
      {canEdit && path !== undefined && (
        <div className={`flex flex-wrap justify-center gap-x-2 text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
          <button type="button" onClick={() => inputRef.current?.click()} disabled={isWorking}
            title="JPG, PNG or WebP, up to 2 MB" className="hover:text-[#ea6036] disabled:opacity-50">
            {isWorking ? 'Saving…' : path ? 'Change photo' : 'Add photo'}
          </button>
          {path && !isWorking && <button type="button" onClick={remove} aria-label="Remove photo" className="hover:text-red-500">Remove</button>}
          <input ref={inputRef} type="file" accept={PROFILE_PHOTO_ACCEPT} onChange={choose} className="hidden" aria-label="Profile photo file" />
        </div>
      )}
      {error && <p role="alert" className="text-center text-[11px] text-red-500">{error}</p>}
    </div>
  );
}

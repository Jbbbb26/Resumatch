import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from './ConfirmDialog';
import { ChangePasswordModal } from './ChangePasswordModal';
import { EmailPreferencesModal } from './EmailPreferencesModal';
import { useUnreadMessageCount } from '../../hooks/useMessages';
import AppIcon from '../../../assets/Icon.png';
import { NotificationBell } from './NotificationBell';
import { supabase } from '../../../supabaseClient.js';
import { hasPasswordLogin } from '../../data/services/authService';

// openApplications: when provided (candidate view) the "Applications" menu item is shown.
// Recruiters don't pass it, so the item is hidden for them.
// onNotificationSelect(notification): open the screen a notification refers to.
// onHome(): go to the main dashboard view. Without it, the home button navigates
// to the dashboard for the user's role.
export const TopHeader = ({ user, isDarkMode, toggleTheme, openProfile, logout, openApplications, applicationsCount, onNotificationSelect, onHome }) => {
  const navigate = useNavigate();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isConfirmingLogout, setIsConfirmingLogout] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isEmailPreferencesOpen, setEmailPreferencesOpen] = useState(false);
  const [passwordNeedsCurrent, setPasswordNeedsCurrent] = useState(true);
  const unreadMessages = useUnreadMessageCount(user?.id);

  const goHome = (event) => {
    event?.preventDefault();
    setIsDropdownOpen(false);
    if (onHome) onHome();
    else navigate(user?.role === 'recruiter' ? '/recruiter-dashboard' : '/candidate-dashboard');
  };

  const confirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout?.();
    } finally {
      setIsLoggingOut(false);
      setIsConfirmingLogout(false);
    }
  };
  const openPasswordForm = async () => {
    setIsDropdownOpen(false);
    try {
      const { data } = await supabase.auth.getUser();
      setPasswordNeedsCurrent(data?.user ? hasPasswordLogin(data.user) : true);
    } catch {
      setPasswordNeedsCurrent(true);
    }
    setIsChangingPassword(true);
  };
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header className={`w-full border-b sticky top-0 z-40 transition-colors duration-200 py-3 ${isDarkMode ? 'bg-[#090e15] border-white/5' : 'bg-white border-slate-200'}`}>
      <div className="flex w-full min-w-0 items-center justify-between gap-2 px-3 sm:px-6">
        <div className="min-w-0 shrink-0">
          <a className="group flex items-center gap-2" href="/" onClick={goHome} aria-label="ResuMatch home">
            <img src={AppIcon} alt="ResuMatch Logo" className="h-9 w-9 shrink-0 rounded object-cover sm:h-10 sm:w-10" />
            <span className={`hidden font-serif text-lg font-bold tracking-normal min-[420px]:inline sm:text-xl ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
              ResuMatch
            </span>
          </a>
        </div>

        <div className="flex min-w-0 items-center gap-2 sm:gap-6">
          
          <div className={`flex items-center gap-2 sm:gap-4 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            <button type="button" onClick={goHome} aria-label="Go to dashboard" title="Dashboard" className={`flex items-center transition-colors ${isDarkMode ? 'hover:text-white' : 'hover:text-slate-900'}`}>
              <svg className="block w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"></path></svg>
            </button>
            {user?.id && (
              <button type="button" onClick={() => navigate('/messages')} title="Messages"
                aria-label={unreadMessages ? `Messages, ${unreadMessages} unread` : 'Messages'}
                className={`relative flex items-center transition-colors ${isDarkMode ? 'hover:text-white' : 'hover:text-slate-900'}`}>
                <svg className="block w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h8M8 14h5m-9 6l3.2-2.4A2 2 0 018.4 17H19a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v14z"></path></svg>
                {unreadMessages > 0 && (
                  <span className={`absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ea6036] px-1 text-[9px] font-bold leading-none text-white ring-2 ${isDarkMode ? 'ring-[#090e15]' : 'ring-white'}`}>
                    {unreadMessages > 9 ? '9+' : unreadMessages}
                  </span>
                )}
              </button>
            )}
            {user?.id && <NotificationBell userId={user.id} isDarkMode={isDarkMode} onSelect={onNotificationSelect} />}
            <button type="button" onClick={toggleTheme} aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'} className={`flex items-center transition-colors ${isDarkMode ? 'hover:text-white' : 'hover:text-slate-900'}`}>
              {isDarkMode ? (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>
              ) : (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"></path></svg>
              )}
            </button>
          </div>
          
          <div className="relative" ref={dropdownRef}>
            <button 
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-1 focus:outline-none sm:gap-2"
            >
              <span className="w-8 h-8 rounded-full bg-[#ea6036] text-white font-bold text-xs flex items-center justify-center">
                {user.initials}
              </span>
              <svg className={`w-3 h-3 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''} ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>

            {isDropdownOpen && (
              <div className={`absolute right-0 mt-3 w-60 border rounded-2xl shadow-2xl py-2 z-50 origin-top-right animate-in fade-in slide-in-from-top-2 ${isDarkMode ? 'bg-[#121b27] border-white/5' : 'bg-white border-slate-200'}`}>
                
                <div className={`px-5 py-3 border-b ${isDarkMode ? 'border-white/5' : 'border-slate-100'}`}>
                  <p className={`text-sm font-bold ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>{user.name}</p>
                  <p className={`text-xs mt-0.5 truncate ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{user.email}</p>
                </div>
                
                <div className={`py-2 border-b space-y-1 ${isDarkMode ? 'border-white/5' : 'border-slate-100'}`}>
                  {openApplications && (
                  <button
                    onClick={() => {
                      setIsDropdownOpen(false);
                      openApplications();
                    }}
                    className={`w-full px-5 py-2.5 flex items-center justify-between transition-colors group ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`}>
                    <div className={`flex items-center gap-3 text-sm group-hover:text-current ${isDarkMode ? 'text-slate-200 group-hover:text-white' : 'text-slate-700 group-hover:text-slate-900'}`}>
                      <svg className={`w-4 h-4 ${isDarkMode ? 'text-slate-400 group-hover:text-slate-300' : 'text-slate-500 group-hover:text-slate-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"></path></svg>
                      Applications
                    </div>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-md ${isDarkMode ? 'text-slate-300 bg-[#1a2636]' : 'text-slate-700 bg-slate-100'}`}>{applicationsCount ?? 0}</span>
                  </button>
                  )}
                  
                  <button 
                    onClick={() => {
                      setIsDropdownOpen(false);
                      openProfile();
                    }}
                    className={`w-full px-5 py-2.5 flex items-center justify-between transition-colors group ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`}
                  >
                    <div className={`flex items-center gap-3 text-sm group-hover:text-current ${isDarkMode ? 'text-slate-200 group-hover:text-white' : 'text-slate-700 group-hover:text-slate-900'}`}>
                      <svg className={`w-4 h-4 ${isDarkMode ? 'text-slate-400 group-hover:text-slate-300' : 'text-slate-500 group-hover:text-slate-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>
                      Profile
                    </div>
                  </button>
                  {user?.id && (
                    <button type="button" onClick={() => { setIsDropdownOpen(false); setEmailPreferencesOpen(true); }}
                      className={`group flex w-full items-center gap-3 px-5 py-2.5 text-left text-sm ${isDarkMode ? 'text-slate-200 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-50'}`}>
                      <svg className={`h-4 w-4 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>
                      Email preferences
                    </button>
                  )}
                  {user?.id && (
                    <button
                      type="button"
                      onClick={openPasswordForm}
                      className={`w-full px-5 py-2.5 flex items-center justify-between transition-colors group ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`}
                    >
                      <div className={`flex items-center gap-3 text-sm ${isDarkMode ? 'text-slate-200 group-hover:text-white' : 'text-slate-700 group-hover:text-slate-900'}`}>
                        <svg className={`w-4 h-4 ${isDarkMode ? 'text-slate-400 group-hover:text-slate-300' : 'text-slate-500 group-hover:text-slate-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"></path></svg>
                        Change password
                      </div>
                    </button>
                  )}
                </div>
                
                <div className="py-2">
                  <button 
                    onClick={() => { setIsDropdownOpen(false); setIsConfirmingLogout(true); }}
                    className="w-full px-5 py-2 flex items-center gap-3 text-sm text-[#e06b52] hover:bg-[#e06b52]/10 transition-colors"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"></path></svg>
                    Log out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {isChangingPassword && (
        <ChangePasswordModal isDarkMode={isDarkMode} needsCurrent={passwordNeedsCurrent} onClose={() => setIsChangingPassword(false)} />
      )}
      {isEmailPreferencesOpen && user?.id && <EmailPreferencesModal userId={user.id} isDarkMode={isDarkMode}
        onClose={() => setEmailPreferencesOpen(false)} />}
      {isConfirmingLogout && (
        <ConfirmDialog
          title="Log out of ResuMatch?"
          message="You'll need to sign in again to see your jobs, applications and notifications."
          confirmLabel="Log out"
          workingLabel="Logging out…"
          isWorking={isLoggingOut}
          isDarkMode={isDarkMode}
          onConfirm={confirmLogout}
          onCancel={() => setIsConfirmingLogout(false)}
        />
      )}
    </header>
  );
};

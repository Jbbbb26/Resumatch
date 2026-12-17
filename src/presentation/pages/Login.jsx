import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  loginWithEmail, 
  loginWithGoogle, 
  logoutUser,
  sendPasswordResetOtp,
  verifyPasswordResetOtp,
  updatePassword,
  getCurrentUser,        
  claimAccountRole,
  accountRole,
  createPublicProfile
} from '../../data/services/authService'; 
import AppIcon from '../../../assets/Icon.png';
import { peekReturnPath, takeReturnPath } from '../../data/services/returnPath';
import { validateEmail, validatePassword } from '../../data/validation';
import { accountEmailDomainProblem } from '../../../supabase/functions/_shared/emailDomains.js';

// The server enforces sign-in cooldowns. This only remembers the countdown in
// this browser so it survives a page refresh.
const LOCK_STORAGE_KEY = 'resumatch_login_lock';
const readLock = (email) => {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCK_STORAGE_KEY) || 'null');
    return saved && saved.email === email.trim().toLowerCase() && saved.until > Date.now() ? saved.until : null;
  } catch { return null; }
};
const saveLock = (email, until) => {
  try { localStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify({ email: email.trim().toLowerCase(), until })); } catch { /* storage unavailable */ }
};
const clearLock = () => { try { localStorage.removeItem(LOCK_STORAGE_KEY); } catch { /* storage unavailable */ } };
const formatCountdown = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
const RESET_RESEND_STORAGE_KEY = 'resumatch_reset_resend';
const RESET_RESEND_COOLDOWN_MS = 60_000;
const readResetResendDeadline = (email) => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RESET_RESEND_STORAGE_KEY) || 'null');
    return saved?.email === email.trim().toLowerCase() && saved.until > Date.now() ? saved.until : 0;
  } catch { return 0; }
};
const saveResetResendDeadline = (email, until) => {
  try { sessionStorage.setItem(RESET_RESEND_STORAGE_KEY, JSON.stringify({ email: email.trim().toLowerCase(), until })); }
  catch { /* storage unavailable; the current page still keeps the cooldown */ }
};

export default function Login() {
  const [verifying, setVerifying] = useState(true);

  const [activeRole, setActiveRole] = useState('job_seeker');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [successMsg, setSuccessMsg] = useState(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(null);
  const [now, setNow] = useState(Date.now());
  const isLocked = Boolean(lockedUntil && lockedUntil > now);
  const [sharedLink] = useState(() => peekReturnPath());
  
  const navigate = useNavigate();
  const location = useLocation();

  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState(null);
  const [resetResending, setResetResending] = useState(false);
  const [resetResendUntil, setResetResendUntil] = useState(0);
  const [resetResendEmail, setResetResendEmail] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const resetResendRemaining = Math.max(0, resetResendUntil - now);

  useEffect(() => {
    const verifyReturningUser = async () => {
      const response = await getCurrentUser();
      // Read before any sessionStorage.clear() below.
      const returnTo = peekReturnPath();
      
      if (response.success && response.data) {
        let userRole = accountRole(response.data);
        const authIntent = sessionStorage.getItem('authIntent');
        const intendedRole = sessionStorage.getItem('intendedRole');

        if (authIntent === 'signup') {
          if (userRole) {
            await logoutUser();
            sessionStorage.clear();
            setError('This Google account is already registered. Please Sign In.');
            setVerifying(false);
            return;
          } else {
            // Recruiters need a work email, not a free email service (FR-AUTH-02).
            const emailProblem = accountEmailDomainProblem(response.data.email, intendedRole, { supabaseUrl: import.meta.env.VITE_SUPABASE_URL });
            if (emailProblem) {
              await logoutUser();
              sessionStorage.clear();
              setError(emailProblem);
              setVerifying(false);
              return;
            }
            const googleName = response.data.user_metadata?.full_name || response.data.user_metadata?.name || '';
            
            const claimed = await claimAccountRole(intendedRole);
            if (!claimed.success) {
              await logoutUser();
              sessionStorage.clear();
              setError(claimed.message);
              setVerifying(false);
              return;
            }

            await createPublicProfile(response.data.id, response.data.email, intendedRole, googleName);
            
            userRole = intendedRole; 
            sessionStorage.clear();
          }
        }

        if (!userRole && authIntent !== 'signup') {
          await logoutUser();
          sessionStorage.clear();
          setError('No account found. Please go to Sign Up to create your workspace.');
          setVerifying(false);
          return;
        }

        navigate(takeReturnPath(userRole, returnTo));
      } else {
        setVerifying(false);
      }
    };

    verifyReturningUser();
  }, [navigate]);

  // Restore a saved cooldown for the typed email, and tick the countdown.
  useEffect(() => {
    const saved = readLock(email);
    setLockedUntil(saved);
  }, [email]);

  useEffect(() => {
    if (!lockedUntil) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= lockedUntil) {
        setLockedUntil(null);
        clearLock();
        setError(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  useEffect(() => {
    if (!isForgotModalOpen || forgotStep !== 2 || !resetResendUntil) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isForgotModalOpen, forgotStep, resetResendUntil]);

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    if (isLocked) return;
    const emailError = validateEmail(email);
    const errors = { email: emailError, password: password ? '' : 'Enter your password.' };
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) return;
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    
    const response = await loginWithEmail(email, password);
    
    if (!response.success) {
      if (response.locked && response.retryAfterSeconds) {
        const until = Date.now() + response.retryAfterSeconds * 1000;
        setNow(Date.now());
        setLockedUntil(until);
        saveLock(email, until);
        setPassword('');
      }
      setError(response.message);
      setLoading(false);
    } else {
      clearLock();
      const userRole = accountRole(response.data.user);
      navigate(takeReturnPath(userRole));
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    sessionStorage.setItem('authIntent', 'login');
    
    const response = await loginWithGoogle('/login'); 
    
    if (!response.success) {
      setError(response.message);
      setGoogleLoading(false);
    }
  };
  if (verifying) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex flex-col items-center justify-center space-y-4">
        <svg className="animate-spin h-10 w-10 text-indigo-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-100" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className="text-slate-500 text-sm font-medium animate-pulse">Verifying authentication...</p>
      </div>
    );
  }

  
  const handleSendOtp = async (e) => {
    e.preventDefault();
    const emailError = validateEmail(forgotEmail);
    if (emailError) { setForgotError(emailError); return; }
    const normalizedEmail = forgotEmail.trim().toLowerCase();
    const existingDeadline = Math.max(readResetResendDeadline(forgotEmail),
      resetResendEmail === normalizedEmail && resetResendUntil > Date.now() ? resetResendUntil : 0);
    if (existingDeadline) {
      setResetResendUntil(existingDeadline);
      setResetResendEmail(normalizedEmail);
      setNow(Date.now());
      setForgotError(null);
      setResetNotice('A code was already sent. Check your inbox or spam folder.');
      setForgotStep(2);
      return;
    }
    setForgotLoading(true);
    setForgotError(null);
    const res = await sendPasswordResetOtp(forgotEmail);
    if (res.success) {
      const sentAt = Date.now();
      const deadline = sentAt + RESET_RESEND_COOLDOWN_MS;
      setNow(sentAt);
      setResetResendUntil(deadline);
      setResetResendEmail(normalizedEmail);
      saveResetResendDeadline(forgotEmail, deadline);
      setResetNotice('');
      setForgotStep(2);
    } else {
      setForgotError(res.message);
    }
    setForgotLoading(false);
  };

  const handleResendOtp = async () => {
    if (forgotLoading || resetResending || Math.max(resetResendUntil, readResetResendDeadline(forgotEmail)) > Date.now()) return;
    setResetResending(true);
    setForgotError(null);
    setResetNotice('');
    const res = await sendPasswordResetOtp(forgotEmail);
    if (res.success) {
      const sentAt = Date.now();
      const deadline = sentAt + RESET_RESEND_COOLDOWN_MS;
      setNow(sentAt);
      setResetResendUntil(deadline);
      setResetResendEmail(forgotEmail.trim().toLowerCase());
      saveResetResendDeadline(forgotEmail, deadline);
      setForgotOtp('');
      setResetNotice('A new code was sent. Check your inbox or spam folder.');
    } else {
      setForgotError(res.message);
    }
    setResetResending(false);
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(forgotOtp)) { setForgotError('Enter the six-digit code sent to your email.'); return; }
    setForgotLoading(true);
    setForgotError(null);
    const res = await verifyPasswordResetOtp(forgotEmail, forgotOtp);
    if (res.success) {
      setForgotStep(3);
    } else {
      setForgotError(res.message);
    }
    setForgotLoading(false);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    const passwordError = validatePassword(newPassword);
    if (passwordError || newPassword !== confirmNewPassword) {
      setForgotError(passwordError || 'Passwords do not match.');
      return;
    }
    setForgotLoading(true);
    setForgotError(null);
    const res = await updatePassword(newPassword);
    if (res.success) {
      setIsForgotModalOpen(false);
      setForgotStep(1);
      setForgotEmail('');
      setForgotOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccessMsg("Password successfully reset! You can now log in.");
    } else {
      setForgotError(res.message);
    }
    setForgotLoading(false);
  };

  const closeForgotModal = () => {
    setIsForgotModalOpen(false);
    setForgotStep(1);
    setForgotError(null);
    setResetNotice('');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] relative font-sans">
      <header className="flex items-center justify-between gap-3 bg-white px-4 py-4 shadow-sm sm:px-6">
        <div className="flex items-center gap-2">
          <img src={AppIcon} alt="ResuMatch Logo" className="w-10 h-10 object-cover rounded" />
          <span className="font-serif text-lg font-bold text-slate-900 sm:text-xl">ResuMatch</span>
        </div>
        <div className="flex items-center gap-2 text-right text-xs text-slate-600 sm:text-sm">
          <Link to="/signup" className="font-semibold text-indigo-600 hover:text-indigo-700">Create an account</Link>
        </div>
      </header>

      <main className="flex-grow flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-8">
          
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold font-serif text-slate-900">Welcome back</h1>
            <p className="text-sm text-slate-500">Sign in to continue to your ResuMatch workspace</p>
          </div>


         <button onClick={handleGoogleLogin} disabled={googleLoading} type="button" className={`w-full flex items-center justify-center gap-2 border border-slate-300 rounded-lg py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors ${googleLoading ? 'opacity-70 cursor-not-allowed' : ''}`}>
  {googleLoading ? (
    <svg className="animate-spin h-5 w-5 text-slate-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
    </svg>
  ) : (
    <img src="https://www.svgrepo.com/show/475656/google-color.svg" alt="Google" className="w-5 h-5" />
  )}
  {googleLoading ? 'Connecting...' : 'Continue with Google'}
</button>

          <div className="relative flex items-center py-2">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink-0 px-4 text-xs text-slate-400">or continue with email</span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          {error && (
            <div role="alert" className="bg-red-50 text-red-600 p-3 rounded-lg text-sm border border-red-100">
              {isLocked
                ? <>Too many failed sign-in attempts. You can try again in <strong>{formatCountdown(lockedUntil - now)}</strong>.</>
                : error}
              {!isLocked && /email.*(confirm|verif)|confirm.*email/i.test(String(error)) && (
                <p className="mt-1.5 text-xs"><Link to="/confirm-email" state={{ email }} className="font-semibold underline">Enter your confirmation code</Link></p>
              )}
              {isLocked && (
                <p className="mt-1.5 text-xs text-red-500">
                  Forgot your password?{' '}
                  <button type="button" onClick={() => { setForgotEmail(email); setIsForgotModalOpen(true); }} className="font-semibold underline">Reset it now</button>
                  {' '}or continue with Google.
                </p>
              )}
            </div>
          )}
          {sharedLink && !error && (
            <div className="bg-indigo-50 text-indigo-700 p-3 rounded-lg text-sm border border-indigo-100">
              Sign in to continue to the {sharedLink.startsWith('/companies/') ? 'company page' : 'job'} you were viewing.
            </div>
          )}
          {successMsg && <div className="bg-emerald-50 text-emerald-600 p-3 rounded-lg text-sm border border-emerald-100">{successMsg}</div>}

          <form onSubmit={handleEmailLogin} noValidate className="space-y-4">
            <div className="space-y-1">
              <label className="text-sm font-medium text-slate-700">Email address</label>
              <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setFieldErrors((current) => ({ ...current, email: '' })); }} required aria-invalid={Boolean(fieldErrors.email)} placeholder="name@example.com" className="w-full border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              {fieldErrors.email && <p role="alert" className="text-xs text-red-600">{fieldErrors.email}</p>}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <label htmlFor="login-password" className="text-sm font-medium text-slate-700">Password</label>
                <button type="button" onClick={() => setIsForgotModalOpen(true)} className="text-xs text-indigo-600 hover:text-indigo-700 font-medium">
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input id="login-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => { setPassword(e.target.value); setFieldErrors((current) => ({ ...current, password: '' })); }} required autoComplete="current-password" aria-invalid={Boolean(fieldErrors.password)} placeholder="Enter your password" className="password-input w-full border border-slate-300 rounded-lg px-4 pr-12 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
                  {showPassword ? (
                    <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 3l18 18M10.58 10.59a2 2 0 002.83 2.82M9.88 5.21A10.98 10.98 0 0112 5c4.48 0 8.27 2.94 9.54 7a10.97 10.97 0 01-3.12 4.73M6.61 6.61A10.96 10.96 0 002.46 12C3.73 16.06 7.52 19 12 19c1.12 0 2.2-.18 3.2-.51" /></svg>
                  ) : (
                    <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.46 12C3.73 7.94 7.52 5 12 5s8.27 2.94 9.54 7c-1.27 4.06-5.06 7-9.54 7S3.73 16.06 2.46 12z" /></svg>
                  )}
                </button>
              </div>
              {fieldErrors.password && <p role="alert" className="text-xs text-red-600">{fieldErrors.password}</p>}
            </div>

            <button type="submit" disabled={loading || isLocked} className={`w-full bg-[#3924D6] hover:bg-indigo-700 text-white rounded-lg py-2.5 text-sm font-medium transition-colors shadow-sm mt-2 flex justify-center items-center ${loading || isLocked ? 'opacity-70 cursor-not-allowed' : ''}`}>
              {loading ? 'Signing in...' : isLocked ? `Try again in ${formatCountdown(lockedUntil - now)}` : 'Sign in'}
            </button>
          </form>

          <div className="text-center pt-2">
            <p className="text-sm text-slate-600">New to ResuMatch? <Link to="/signup" className="text-indigo-600 font-medium hover:underline">Create an account</Link></p>
          </div>
        </div>
      </main>

      <footer className="flex flex-col sm:flex-row items-center justify-between gap-3 px-8 py-6 text-xs font-medium text-slate-500">
        <div>© {new Date().getFullYear()} ResuMatch. All rights reserved.</div>
        <div className="flex gap-6">
          <Link to="/privacy" className="hover:text-slate-800">Privacy Policy</Link>
          <Link to="/terms" className="hover:text-slate-800">Terms of Service</Link>
        </div>
      </footer>

      {isForgotModalOpen && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 overflow-hidden">
            
            <div className="flex justify-between items-center p-5 border-b border-slate-100">
              <h2 className="text-lg font-semibold text-slate-900">Reset Password</h2>
              <button onClick={closeForgotModal} className="text-slate-400 hover:text-slate-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
              </button>
            </div>

            <div className="p-6">
              {forgotError && <div className="mb-4 bg-red-50 text-red-600 p-3 rounded-lg text-sm border border-red-100">{forgotError}</div>}

              {forgotStep === 1 && (
                <form onSubmit={handleSendOtp} noValidate className="space-y-4">
                  <p className="text-sm text-slate-500 mb-2">Enter your email address and we'll send you a 6-digit verification code.</p>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email address</label>
                    <input type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} required placeholder="name@example.com" className="w-full border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
                  </div>
                  <button type="submit" disabled={forgotLoading} className="w-full bg-[#3924D6] hover:bg-indigo-700 text-white rounded-lg py-2.5 text-sm font-medium">
                    {forgotLoading ? 'Sending...' : 'Send OTP'}
                  </button>
                </form>
              )}

              {forgotStep === 2 && (
                <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
                  <p className="text-sm text-slate-500 mb-2">Enter the 6-digit code sent to <span className="font-semibold text-slate-700">{forgotEmail}</span></p>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">One-Time Password (OTP)</label>
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={forgotOtp} onChange={(e) => { setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); setForgotError(null); }} required placeholder="123456" className="w-full border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none tracking-widest" maxLength={6} />
                  </div>
                  <button type="submit" disabled={forgotLoading} className="w-full bg-[#3924D6] hover:bg-indigo-700 text-white rounded-lg py-2.5 text-sm font-medium">
                    {forgotLoading ? 'Verifying...' : 'Verify Code'}
                  </button>
                  <div className="text-center text-sm text-slate-500">
                    <button type="button" onClick={handleResendOtp} disabled={forgotLoading || resetResending || resetResendRemaining > 0}
                      className="font-semibold text-indigo-600 hover:underline disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline">
                      {resetResending ? 'Sending…' : resetResendRemaining > 0 ? `Resend code in ${formatCountdown(resetResendRemaining)}` : 'Resend code'}
                    </button>
                  </div>
                  {resetNotice && <p role="status" className="text-center text-sm text-emerald-700">{resetNotice}</p>}
                </form>
              )}

              {forgotStep === 3 && (
                <form onSubmit={handleResetPassword} noValidate className="space-y-4">
                  <p className="text-sm text-slate-500 mb-2">Code verified. Please enter your new password.</p>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">New Password</label>
                    <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required placeholder="At least 8 characters" minLength={8} className="w-full border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Confirm new password</label>
                    <input type="password" value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)} required autoComplete="new-password"
                      className="w-full border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
                    {confirmNewPassword && confirmNewPassword !== newPassword && <p role="alert" className="mt-1 text-xs text-red-600">Passwords do not match.</p>}
                  </div>
                  {newPassword && validatePassword(newPassword) && <p className="text-xs text-red-600">{validatePassword(newPassword)}</p>}
                  <button type="submit" disabled={forgotLoading} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg py-2.5 text-sm font-medium">
                    {forgotLoading ? 'Saving...' : 'Update Password'}
                  </button>
                </form>
              )}
            </div>

          </div>
        </div>
      )}
    </div>
  );
}

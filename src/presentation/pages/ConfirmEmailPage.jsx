import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AppIcon from '../../../assets/Icon.png';
import { accountRole, resendSignupOtp, verifySignupOtp } from '../../data/services/authService';
import { takeReturnPath } from '../../data/services/returnPath';
import { validateEmail } from '../../data/validation';

const CODE_LENGTH = 6;

export default function ConfirmEmailPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [email] = useState(() => (location.state?.email || sessionStorage.getItem('pendingSignupEmail') || '').trim());
  const [digits, setDigits] = useState(() => Array(CODE_LENGTH).fill(''));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [resending, setResending] = useState(false);
  const inputsRef = useRef([]);

  const code = digits.join('');
  const hasEmail = !validateEmail(email);

  const focusBox = (index) => {
    const box = inputsRef.current[Math.max(0, Math.min(CODE_LENGTH - 1, index))];
    if (box) { box.focus(); box.select(); }
  };

  const fillFrom = (index, text) => {
    const clean = text.replace(/\D/g, '');
    if (!clean) return;
    setDigits((current) => {
      const next = [...current];
      for (let i = 0; i < clean.length && index + i < CODE_LENGTH; i += 1) next[index + i] = clean[i];
      return next;
    });
    setError('');
    focusBox(index + clean.length);
  };

  const handleChange = (index, value) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      setDigits((current) => { const next = [...current]; next[index] = ''; return next; });
      return;
    }
    // Typing over an existing digit yields two characters: keep the new one.
    // Longer values come from SMS/email autofill and fill the following boxes.
    fillFrom(index, clean.length === 2 && digits[index] ? clean.replace(digits[index], '') || clean[1] : clean);
  };

  const handleKeyDown = (index, event) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      setDigits((current) => { const next = [...current]; next[index - 1] = ''; return next; });
      focusBox(index - 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (index, event) => {
    event.preventDefault();
    fillFrom(index, event.clipboardData.getData('text'));
  };

  const confirm = async (event) => {
    event.preventDefault();
    if (!hasEmail) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter all six digits of the code.');
      return;
    }
    setWorking(true);
    setError('');
    const result = await verifySignupOtp(email, code);
    setWorking(false);
    if (!result.success) { setError(result.message); return; }
    sessionStorage.removeItem('pendingSignupEmail');
    const role = accountRole(result.data.user);
    navigate(takeReturnPath(role), { replace: true });
  };

  const resend = async () => {
    if (!hasEmail) return;
    setResending(true);
    setError('');
    setNotice('');
    const result = await resendSignupOtp(email);
    setResending(false);
    if (!result.success) { setError(result.message); return; }
    setDigits(Array(CODE_LENGTH).fill(''));
    focusBox(0);
    setNotice('A new code is on its way. Check your inbox and spam folder.');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] font-sans">
      <header className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-2">
          <img src={AppIcon} alt="ResuMatch logo" className="h-10 w-10 rounded object-cover" />
          <span className="font-serif text-lg font-bold text-slate-900 sm:text-xl">ResuMatch</span>
        </div>
        <Link to="/login" className="text-sm font-semibold text-indigo-600 hover:underline">Sign in</Link>
      </header>
      <main className="flex flex-1 items-center justify-center p-3 sm:p-6">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
            <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-2xl font-bold text-slate-900">Check your email</h1>
            {hasEmail ? (
              <p className="text-sm text-slate-600">
                We sent a six-digit code to{' '}
                <span className="break-all font-semibold text-slate-900">{email}</span>.
                {' '}Enter it below to activate your account.
              </p>
            ) : (
              <p className="text-sm text-slate-600">
                We couldn't find the email you signed up with. Please{' '}
                <Link to="/signup" className="font-semibold text-indigo-600 hover:underline">sign up again</Link>.
              </p>
            )}
          </div>

          {hasEmail && (
            <form onSubmit={confirm} noValidate className="space-y-5">
              <fieldset>
                <legend className="sr-only">Six-digit confirmation code</legend>
                <div className="flex justify-center gap-2 sm:gap-3">
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => { inputsRef.current[index] = el; }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      autoFocus={index === 0}
                      maxLength={CODE_LENGTH}
                      value={digit}
                      onChange={(event) => handleChange(index, event.target.value)}
                      onKeyDown={(event) => handleKeyDown(index, event)}
                      onPaste={(event) => handlePaste(index, event)}
                      onFocus={(event) => event.target.select()}
                      aria-label={`Digit ${index + 1}`}
                      aria-invalid={Boolean(error)}
                      className={`h-12 w-10 rounded-lg border text-center text-xl font-semibold text-slate-900 outline-none transition-colors focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 sm:h-14 sm:w-12 ${error ? 'border-red-400' : 'border-slate-300'}`}
                    />
                  ))}
                </div>
              </fieldset>

              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}

              <button type="submit" disabled={working || code.length !== CODE_LENGTH}
                className="w-full rounded-lg bg-[#4F46E5] px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                {working ? 'Confirming…' : 'Confirm email'}
              </button>
            </form>
          )}

          <div className="space-y-2 border-t border-slate-200 pt-4 text-sm text-slate-600">
            {hasEmail && (
              <p>
                Didn't receive the code?{' '}
                <button type="button" onClick={resend} disabled={resending} className="font-semibold text-indigo-600 hover:underline disabled:opacity-50">
                  {resending ? 'Sending…' : 'Resend code'}
                </button>
              </p>
            )}
            <p>
              Wrong email?{' '}
              <Link to="/signup" className="font-semibold text-indigo-600 hover:underline">Go back to sign up</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AppIcon from '../../../assets/Icon.png';
import { resendSignupOtp, verifySignupOtp } from '../../data/services/authService';
import { takeReturnPath } from '../../data/services/returnPath';
import { validateEmail } from '../../data/validation';

export default function ConfirmEmailPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState(() => location.state?.email || sessionStorage.getItem('pendingSignupEmail') || '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [resending, setResending] = useState(false);

  const confirm = async (event) => {
    event.preventDefault();
    const emailError = validateEmail(email);
    if (emailError || !/^\d{6}$/.test(code)) {
      setError(emailError || 'Enter the six-digit code sent to your email.');
      return;
    }
    setWorking(true);
    setError('');
    const result = await verifySignupOtp(email, code);
    setWorking(false);
    if (!result.success) { setError(result.message); return; }
    sessionStorage.removeItem('pendingSignupEmail');
    const role = result.data.user?.user_metadata?.role;
    navigate(takeReturnPath(role), { replace: true });
  };

  const resend = async () => {
    const emailError = validateEmail(email);
    if (emailError) { setError(emailError); return; }
    setResending(true);
    setError('');
    setNotice('');
    const result = await resendSignupOtp(email);
    setResending(false);
    if (!result.success) { setError(result.message); return; }
    sessionStorage.setItem('pendingSignupEmail', email.trim());
    setNotice('A new six-digit code has been sent. Check your inbox and spam folder.');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9FA] font-sans">
      <header className="flex items-center justify-between border-b border-slate-100 bg-white px-8 py-4">
        <div className="flex items-center gap-2">
          <img src={AppIcon} alt="ResuMatch logo" className="h-10 w-10 rounded object-cover" />
          <span className="font-serif text-xl font-bold text-slate-900">ResuMatch</span>
        </div>
        <Link to="/login" className="text-sm font-semibold text-indigo-600 hover:underline">Sign in</Link>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="font-serif text-2xl font-bold text-slate-900">Confirm your email</h1>
          <p className="text-sm text-slate-600">Enter the six-digit code sent to your email. Your account can be used after confirmation.</p>
          <form onSubmit={confirm} noValidate className="space-y-4">
            <label className="block space-y-1 text-sm font-semibold text-slate-700">
              <span>Email address</span>
              <input type="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(''); }} autoComplete="email" maxLength={254}
                className="w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-indigo-600" />
            </label>
            <label className="block space-y-1 text-sm font-semibold text-slate-700">
              <span>Confirmation code</span>
              <input type="text" inputMode="numeric" autoComplete="one-time-code" value={code}
                onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                maxLength={6} pattern="[0-9]{6}" aria-invalid={Boolean(error && !/^\d{6}$/.test(code))}
                placeholder="123456" className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-lg tracking-[0.25em] outline-none focus:border-indigo-600" />
            </label>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
            <button type="submit" disabled={working || !email || code.length !== 6}
              className="w-full rounded-lg bg-[#3924D6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
              {working ? 'Confirming…' : 'Confirm email'}
            </button>
          </form>
          <div className="border-t border-slate-200 pt-4 text-sm text-slate-600">
            Didn't receive the code?{' '}
            <button type="button" onClick={resend} disabled={resending} className="font-semibold text-indigo-600 hover:underline disabled:opacity-50">
              {resending ? 'Sending…' : 'Resend code'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

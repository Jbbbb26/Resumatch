import { useEffect, useState } from 'react';
import { supabase } from '../../../supabaseClient.js';

export function EmailPreferencesModal({ userId, onClose, isDarkMode }) {
  const [values, setValues] = useState({ application_emails: true, message_emails: true });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    supabase.from('notification_preferences').select('application_emails,message_emails')
      .eq('user_id', userId).maybeSingle().then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) setError(loadError.message);
        else if (data) setValues(data);
        setLoading(false);
      });
    return () => { active = false; };
  }, [userId]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const { error: saveError } = await supabase.from('notification_preferences').upsert({
      user_id: userId, ...values, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    setSaving(false);
    if (saveError) setError(saveError.message);
    else onClose();
  };

  const surface = isDarkMode ? 'border-white/10 bg-[#121b27] text-slate-100' : 'border-slate-200 bg-white text-slate-900';
  return <div role="dialog" aria-modal="true" aria-labelledby="email-preferences-title"
    className="fixed inset-0 z-[70] flex items-center justify-center p-4">
    <button type="button" aria-label="Close email preferences" onClick={onClose}
      className="absolute inset-0 cursor-default bg-slate-900/50 backdrop-blur-sm" />
    <form onSubmit={save} className={`relative w-full max-w-md rounded-2xl border p-6 shadow-2xl ${surface}`}>
      <div className="flex items-start justify-between gap-4"><div>
        <h2 id="email-preferences-title" className="font-serif text-2xl font-bold">Email preferences</h2>
        <p className="mt-1 text-sm opacity-70">Choose which updates arrive by email. In-app alerts stay on.</p>
      </div><button type="button" onClick={onClose} aria-label="Close" className="text-xl opacity-70 hover:opacity-100">×</button></div>
      {loading ? <p role="status" className="py-6 text-sm opacity-70">Loading preferences…</p> : <div className="mt-6 space-y-4">
        {[
          ['application_emails', 'Application updates', 'New applications, withdrawals, status changes and interview details'],
          ['message_emails', 'New messages', 'A notice when someone messages you about an application'],
        ].map(([key, label, description]) => <label key={key} className="flex cursor-pointer items-start justify-between gap-4">
          <span><span className="block text-sm font-semibold">{label}</span><span className="block text-xs opacity-70">{description}</span></span>
          <input type="checkbox" checked={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.checked }))}
            className="mt-1 h-5 w-5 accent-[#4fa784]" />
        </label>)}
      </div>}
      {error && <p role="alert" className="mt-4 text-sm text-red-500">{error}</p>}
      <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose}
        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Cancel</button>
        <button type="submit" disabled={loading || saving}
          className="rounded-lg bg-[#ea6036] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save preferences'}</button></div>
    </form>
  </div>;
}

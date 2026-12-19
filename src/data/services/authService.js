import { supabase } from '../../../supabaseClient.js';
import { apiFetch } from './apiClient.js';
import { cleanPersonName, validateAccountEmail, validateEmail, validateName, validatePassword, validateRequiredText } from '../validation.js';
import { clearCandidateProfileCache } from '../candidateProfileCache.js';

export const registerUser = async (email, password, role, fullName, companyName) => {
  try {
    const inputError = validateAccountEmail(email, role) || validateName(fullName) || validatePassword(password)
      || (role === 'recruiter' ? validateRequiredText(companyName, 'Company name', 120) : '');
    if (inputError || !['recruiter', 'job_seeker'].includes(role)) {
      return { success: false, message: inputError || 'Choose an account type.' };
    }
    const emailCheck = await apiFetch('/api/check-email', { method: 'POST', body: JSON.stringify({ email: email.trim(), role }) });
    if (!emailCheck?.success) return { success: false, message: emailCheck?.message || 'Could not check this email address. Please try again.' };
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password: password,
      options: {
        data: {
          role: role,
          full_name: fullName.trim(),
          company_name: role === 'recruiter' ? companyName.trim() : null,
        }
      }
    });
    
    if (error) throw error;

    // Detect silent duplicate rejection by Supabase
    if (data?.user && data.user.identities && data.user.identities.length === 0) {
      return { success: false, message: 'already registered' };
    }
    if (data?.session) {
      await supabase.auth.signOut();
      return { success: false, message: 'Email confirmation is not enabled in Supabase Auth. Please contact support before using this account.' };
    }
    
    return { success: true, data };
  } catch (error) {
    return { success: false, message: error?.message || 'Registration failed' };
  }
};
export const verifySignupOtp = async (email, otp) => {
  const inputError = validateEmail(email);
  if (inputError || !/^\d{6}$/.test(String(otp || ''))) {
    return { success: false, message: inputError || 'Enter the six-digit code sent to your email.' };
  }
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: otp, type: 'email' });
    if (error) throw error;
    if (!data?.session || !data?.user?.email_confirmed_at) {
      return { success: false, message: 'Email confirmation did not complete. Please try again.' };
    }
    return { success: true, data };
  } catch (error) {
    return { success: false, message: error?.message || 'Could not confirm your email.' };
  }
};

export const resendSignupOtp = async (email) => {
  const inputError = validateEmail(email);
  if (inputError) return { success: false, message: inputError };
  try {
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    if (error) throw error;
    return { success: true };
  } catch (error) {
    return { success: false, message: error?.message || 'Could not resend the code.' };
  }
};
// Signs in through the API server, which limits failed attempts (5 per email, then a cooldown),
// then stores the returned session in this browser.
// Failure results may include { attemptsLeft } or { locked: true, retryAfterSeconds }.
export const loginWithEmail = async (email, password) => {
  try {
    const result = await apiFetch('/api/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (!result?.success) {
      return {
        success: false,
        message: result?.message || 'Sign-in failed. Please try again.',
        attemptsLeft: result?.attemptsLeft ?? null,
        locked: Boolean(result?.locked),
        retryAfterSeconds: result?.retryAfterSeconds ?? null,
      };
    }
    const { session, user } = result.data || {};
    const { error } = await supabase.auth.setSession({
      access_token: session?.access_token,
      refresh_token: session?.refresh_token,
    });
    if (error) throw error;
    return { success: true, data: { user, session } };
  } catch (error) {
    return { success: false, message: error?.message || 'Sign-in failed. Please try again.' };
  }
};
export const loginWithGoogle = async (redirectToPath = '/candidate-dashboard') => {
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        // Works locally (http://localhost:5173) and on Vercel. Add both URLs under
        // Supabase > Authentication > URL Configuration > Redirect URLs.
        redirectTo: `${window.location.origin}${redirectToPath}`,
        // Always show Google's account chooser instead of reusing the last account.
        queryParams: { prompt: 'select_account' },
      }
    });

    if (error) throw error;
    return { success: true, data };
    
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const logoutUser = async () => {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    clearCandidateProfileCache();
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
};
export const getCurrentUser = async () => {
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    
    if (error) throw error;
    return { success: true, data: user };
  } catch (error) {
    return { success: false, message: error.message };
  }
};
export const createPublicProfile = async (userId, email, role, fullName = '') => {
  try {
    const tableName = role === 'recruiter' ? 'employers' : 'candidate_profiles';
    
    // Google sign-in skips the sign-up form, so its name is cleaned here ("Last, First" → "First Last").
    const nameParts = (role === 'recruiter' ? fullName.trim() : cleanPersonName(fullName)).split(/\s+/);
    const firstName = nameParts[0] || 'Unknown';
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

    const { data: existingProfile } = await supabase
      .from(tableName)
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (!existingProfile) {
      const insertData = role === 'recruiter'
        ? { id: userId, email: email, companyName: fullName || 'Company Workspace' }
        : { id: userId, email: email, firstName: firstName, lastName: lastName };

      const { error } = await supabase.from(tableName).insert([insertData]);
      if (error) throw error;
      
    } else if (role === 'job_seeker' && (!existingProfile.firstName || !existingProfile.lastName)) {
      if (fullName) {
        await supabase.from(tableName).update({ 
          firstName: firstName, 
          lastName: lastName 
        }).eq('id', userId);
      }
    }
    
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

// The account's role (job_seeker or recruiter). It is read from app_metadata, which
// only the server can write; user_metadata can be changed by the user, so it is not used.
export const accountRole = (user) => {
  const role = user?.app_metadata?.role;
  return role === 'job_seeker' || role === 'recruiter' ? role : null;
};

// Google sign-up: asks the API to set the new account's role (once), then refreshes
// the session so it carries the role.
export const claimAccountRole = async (role) => {
  const result = await apiFetch('/api/account/role', { method: 'POST', body: JSON.stringify({ role }) });
  if (!result?.success) return { success: false, message: result?.message || 'Your account could not be set up.' };
  await supabase.auth.refreshSession();
  return { success: true, data: result.data };
};
export const sendPasswordResetOtp = async (email) => {
  try {
    const inputError = validateEmail(email);
    if (inputError) return { success: false, message: inputError };
    const { data, error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) return { success: false, message: error.message };
    return { success: true, data };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const verifyPasswordResetOtp = async (email, otp) => {
  try {
    if (validateEmail(email) || !/^\d{6}$/.test(String(otp || ''))) return { success: false, message: 'Enter the six-digit code sent to your email.' };
    const { data, error } = await supabase.auth.verifyOtp({
      email: email,
      token: otp,
      type: 'recovery'
    });
    if (error) return { success: false, message: error.message };
    return { success: true, data };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const updatePassword = async (newPassword) => {
  try {
    const inputError = validatePassword(newPassword);
    if (inputError) return { success: false, message: inputError };
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword
    });
    if (error) return { success: false, message: error.message };
    
    await supabase.auth.signOut(); 
    
    return { success: true, data };
  } catch (error) {
    return { success: false, message: error.message };
  }
};
export const isStrongPassword = (password) => !validatePassword(password);

/** True when the account can sign in with an email + password (not Google-only). */
export const hasPasswordLogin = (user) => Boolean(
  user?.identities?.some((identity) => identity.provider === 'email')
  || user?.app_metadata?.providers?.includes('email')
  || user?.app_metadata?.provider === 'email'
);

/**
 * Change the signed-in user's password. The current password is checked first
 * (accounts created with Google have none, so they can set one directly).
 * The user stays signed in.
 */
export const changePassword = async (currentPassword, newPassword) => {
  try {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return { success: false, message: 'Your session has expired. Please sign in again.' };
    const inputError = validatePassword(newPassword);
    if (inputError) return { success: false, message: inputError };

    if (hasPasswordLogin(user)) {
      if (!currentPassword) return { success: false, message: 'Enter your current password.' };
      if (currentPassword === newPassword) return { success: false, message: 'Your new password must be different from the current one.' };
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
      if (verifyError) return { success: false, message: 'Your current password is incorrect.' };
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { success: false, message: error.message };
    return { success: true };
  } catch (error) {
    return { success: false, message: error?.message || 'Could not change your password.' };
  }
};

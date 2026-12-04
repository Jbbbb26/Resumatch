export const AUTH_EMAIL_CONTENT = {
  signup: {
    subject: 'Confirm your email | ResuMatch',
    heading: 'Confirm your email',
    message: 'Enter this six-digit code in ResuMatch to confirm your email and activate your account.',
    securityNote: 'If you did not create a ResuMatch account, you can ignore this email. Do not share this code with anyone.',
  },
  recovery: {
    subject: 'Reset your password | ResuMatch',
    heading: 'Reset your password',
    message: 'Enter this six-digit code in ResuMatch to continue resetting your password.',
    securityNote: 'If you did not request a password reset, you can ignore this email. Do not share this code with anyone.',
  },
};

export const AUTH_EMAIL_SUBJECTS = Object.fromEntries(
  Object.entries(AUTH_EMAIL_CONTENT).map(([action, content]) => [action, content.subject]),
);

export function authEmailProblem(emailData) {
  if (!AUTH_EMAIL_SUBJECTS[emailData?.email_action_type]) return 'Unsupported auth email action.';
  if (!/^\d{6}$/.test(emailData?.token || '')) return 'Supabase Auth must provide a six-digit code.';
  return '';
}

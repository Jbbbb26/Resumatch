// The account role (job_seeker or recruiter) is read from app_metadata, which only
// the server can write. user_metadata can be edited by the signed-in user, so it is
// never trusted for access (see the server_controlled_role migration).

export const ACCOUNT_ROLES = Object.freeze(['job_seeker', 'recruiter']);

export const accountRole = (user) => {
  const role = user?.app_metadata?.role;
  return ACCOUNT_ROLES.includes(role) ? role : null;
};

/**
 * POST /api/account/role { role } - sets the role once, for an account created
 * without one (Google sign-up). Recruiters must pass the work-email check.
 * Calling it again with the same role is a no-op; a different role is refused.
 */
export function createClaimRoleHandler({ supabase, checkEmailDomain }) {
  return async (req, res) => {
    const role = req.body?.role;
    if (!ACCOUNT_ROLES.includes(role)) {
      return res.status(422).json({ success: false, message: 'Choose Job Seeker or Employer.' });
    }

    const current = accountRole(req.user);
    if (current === role) return res.json({ success: true, data: { role } });
    if (current) {
      return res.status(409).json({ success: false, message: 'This account is already registered. Please Sign In.' });
    }

    const emailProblem = await checkEmailDomain(req.user.email, role);
    if (emailProblem) return res.status(422).json({ success: false, message: emailProblem });

    const { error } = await supabase.auth.admin.updateUserById(req.user.id, {
      app_metadata: { role },
      user_metadata: { role },
    });
    if (error) {
      console.error('Set account role error:', error.message || error);
      return res.status(500).json({ success: false, message: 'Your account could not be set up. Please try again.' });
    }
    return res.json({ success: true, data: { role } });
  };
}

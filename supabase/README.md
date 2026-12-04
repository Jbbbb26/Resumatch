# ResuMatch – Supabase setup

Everything the app needs in Supabase, in the order to set it up.
Project ref used by the current app: `szrjvrfdjadaltxoqsiq`

## 1. Database migrations (SQL Editor → New query → paste → Run)

Run each file in `supabase/migrations/` once, **in this order**. All of them are safe to run again.

| # | File | Adds |
|---|------|------|
| 1 | `20261009_fix_candidate_names_and_resume_delete.sql` | Candidate name fixes, resume delete |
| 2 | `20261009b_apply_once_and_reapply.sql` | One application per job, 30-day re-apply rule |
| 3 | `20261013_job_listing_archive_and_hiring_status.sql` | Open/closed and archived jobs |
| 4 | `20261013_job_listing_attachments.sql` | Job attachments |
| 5 | `20261013_recruiter_pipeline.sql` | Pipeline stages and history |
| 6 | `20261014_candidate_application_forms.sql` | Application details, `apply_to_job` |
| 7 | `20261024_job_match_analysis.sql` | Per-requirement match score cache |
| 8 | `20261025_employer_profile_fields.sql` | Company website, size, location, description |
| 9 | `20261025b_notifications.sql` | In-app notifications (bell) |
| 10 | `20261025c_job_salary_and_filters.sql` | Optional salary, experience level, category |
| 11 | `20261025d_application_interview_and_feedback.sql` | Interview scheduling, candidate feedback |
| 12 | `20261025e_withdraw_application.sql` | Candidates can withdraw applications |
| 13 | `20261025f_company_logo_and_gallery.sql` | Company logo and 5-photo gallery (`company-media` bucket) |
| 14 | `20261025g_login_attempt_limits.sql` | Sign-in attempt limits and cooldowns |
| 15 | `20261025h_messaging.sql` | Recruiter ↔ applicant messages |
| 16 | `20261025i_public_job_and_company.sql` | Public job and company pages for shared links (signed-out visitors) |
| 17 | `20261203_pipeline_and_messaging_guards.sql` | Forward-only pipeline moves and read-only messaging for terminal applications |
| 18 | `20261203_notification_email_webhook.sql` | Deliver candidate status and interview notifications to the EmailJS Edge Function |

The `get_recommended_jobs` function and the base tables (`job_postings`, `candidate_profiles`,
`employers`, `applications`) were created in the dashboard before these files existed.

For hosted projects, also set the Supabase Auth password policy to a minimum of 8 characters
with uppercase, lowercase, and numeric characters. `supabase/config.toml` sets that policy
for local Supabase only. Migration 17 must be applied to the hosted database before the
pipeline and messaging rules are enforced for direct Supabase writes.

## 2. Edge Functions

Deploy from the project folder (PowerShell: use `npx.cmd` if `npx` is blocked):

```
npx supabase functions deploy confirm-email --project-ref szrjvrfdjadaltxoqsiq --no-verify-jwt
npx supabase functions deploy send-notification-email --project-ref szrjvrfdjadaltxoqsiq --no-verify-jwt
```

| Function | Triggered by | Purpose |
|----------|--------------|---------|
| `confirm-email` | Authentication → Hooks → **Send Email** hook (HTTPS) | Six-digit sign-up confirmation and password-reset codes |
| `send-notification-email` | Migration 18: `notifications` insert trigger with Vault secret | Emails for status changes and interview updates |

Set **Authentication → Sign In / Providers → Email → Confirm Email** on in the hosted
project, set OTP length to **6** and expiry to **3600 seconds**, then point its single
**Send Email** HTTP hook to `confirm-email`. The older `send-emailjs-otp` function name
remains as a compatibility entry point while switching the hook. The hook handles
both sign-up and password recovery; Supabase Auth generates, expires, and verifies
the codes. A signup gets no session until its code is verified.

For pipeline emails, store the Edge Function URL under `notification_email_url`
and a long random webhook secret under `notification_webhook_secret` in Supabase
Vault. Set that same secret as the `NOTIFICATION_WEBHOOK_SECRET` Edge Function
secret. Then apply migration 18. It dispatches `status_changed` and
`interview_updated` notifications to `send-notification-email`; the function
emails the application candidate with the new status and application link.
Do not also create a Dashboard webhook for those same notifications, or each
change will send two emails.

## 3. Edge Function secrets (Edge Functions → Secrets, or `supabase secrets set`)

| Secret | Used by |
|--------|---------|
| `EMAILJS_SERVICE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` | both email functions |
| `EMAILJS_TEMPLATE_ID` | OTP template |
| `SEND_EMAIL_HOOK_SECRET` | OTP hook signature (from the Send Email hook) |
| `EMAILJS_NOTIFICATION_TEMPLATE_ID` | update-email template |
| `NOTIFICATION_WEBHOOK_SECRET` | must equal the webhook's `x-webhook-secret` header |
| `APP_URL` | link in update emails (your Vercel URL) |
| `EMAIL_TIMEZONE` *(optional)* | interview time zone, default `Asia/Manila` |
| `EMAIL_RECRUITER_NOTIFICATIONS` *(optional)* | `true` to also email recruiters |

EmailJS: **Account → Security → Allow EmailJS API for non-browser applications** must be on,
and each template's **To Email** must be exactly `{{to_email}}`.
The message copy and required EmailJS template fields are in
[`email-templates/README.md`](email-templates/README.md).

## 4. Server environment (`.env` locally, Railway → Variables in production)

See `.env.example`. Required: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY`,
`SUPABASE_ANON_KEY`, and `CORS_ORIGINS` in production.

## 5. Free-plan reminders

- 500 MB database, 1 GB file storage, 2M realtime messages / month.
- The project pauses after 7 days without activity — restore it from the dashboard.
- Usage: Organization settings → Usage.

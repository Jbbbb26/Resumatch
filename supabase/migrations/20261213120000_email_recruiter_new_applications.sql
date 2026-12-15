-- Email the recruiter when someone applies (or applies again), as well as on withdrawal.
-- The Edge Function checks the recruiter's "application emails" preference, and
-- net.http_post is asynchronous, so a failed email never blocks the application.
-- Deploy the send-notification-email function before running this.
drop trigger if exists notifications_email_candidate on public.notifications;
create trigger notifications_email_candidate
after insert on public.notifications
for each row when (new.type in
  ('status_changed', 'interview_updated', 'new_message', 'withdrawn', 'new_applicant', 'reapplied'))
execute function public.email_candidate_notification();

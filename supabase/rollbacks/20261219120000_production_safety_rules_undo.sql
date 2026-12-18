-- Undo for migrations/20261219120000_production_safety_rules.sql.
-- Puts STAGING back exactly as it was on 2026-12-19 before that migration.
-- Never run this on production: production had these rules from the start.

begin;

alter table public.applications drop constraint if exists applications_candidate_id_job_id_key;
alter table public.saved_jobs drop constraint if exists saved_jobs_candidate_job_unique;
alter table public.job_postings drop constraint if exists job_postings_salary_valid;

alter table public.applications
  rename constraint applications_interview_mode_valid to applications_interview_mode_check;
alter table public.employers
  rename constraint employers_gallery_photos_max_5 to employers_gallery_photos_check;
alter table public.job_postings
  rename constraint job_postings_experience_level_valid to job_postings_experience_level_check;

alter table public.application_stage_history
  drop constraint application_stage_history_application_id_fkey,
  add constraint application_stage_history_application_id_fkey
    foreign key (application_id) references public.applications(id),
  drop constraint application_stage_history_changed_by_fkey,
  add constraint application_stage_history_changed_by_fkey
    foreign key (changed_by) references auth.users(id);

alter table public.applications
  drop constraint applications_candidate_id_fkey,
  add constraint applications_candidate_id_fkey
    foreign key (candidate_id) references public.candidate_profiles(id),
  drop constraint applications_job_id_fkey,
  add constraint applications_job_id_fkey
    foreign key (job_id) references public.job_postings(id);

alter table public.candidate_profiles
  drop constraint candidate_profiles_id_fkey,
  add constraint candidate_profiles_id_fkey foreign key (id) references auth.users(id);

alter table public.employers
  drop constraint employers_id_fkey,
  add constraint employers_id_fkey foreign key (id) references auth.users(id);

alter table public.job_listing_attachments
  drop constraint job_listing_attachments_job_id_fkey,
  add constraint job_listing_attachments_job_id_fkey
    foreign key (job_id) references public.job_postings(id);

alter table public.job_match_analysis
  drop constraint job_match_analysis_candidate_id_fkey,
  add constraint job_match_analysis_candidate_id_fkey
    foreign key (candidate_id) references auth.users(id),
  drop constraint job_match_analysis_job_id_fkey,
  add constraint job_match_analysis_job_id_fkey
    foreign key (job_id) references public.job_postings(id);

alter table public.job_postings
  drop constraint job_postings_recruiter_id_fkey,
  add constraint job_postings_recruiter_id_fkey
    foreign key (recruiter_id) references auth.users(id);

alter table public.messages
  drop constraint messages_application_id_fkey,
  add constraint messages_application_id_fkey
    foreign key (application_id) references public.applications(id),
  drop constraint messages_recipient_id_fkey,
  add constraint messages_recipient_id_fkey
    foreign key (recipient_id) references auth.users(id),
  drop constraint messages_sender_id_fkey,
  add constraint messages_sender_id_fkey
    foreign key (sender_id) references auth.users(id);

alter table public.notifications
  drop constraint notifications_application_id_fkey,
  add constraint notifications_application_id_fkey
    foreign key (application_id) references public.applications(id),
  drop constraint notifications_job_id_fkey,
  add constraint notifications_job_id_fkey
    foreign key (job_id) references public.job_postings(id),
  drop constraint notifications_user_id_fkey,
  add constraint notifications_user_id_fkey
    foreign key (user_id) references auth.users(id);

alter table public.saved_jobs
  drop constraint saved_jobs_candidate_id_fkey,
  add constraint saved_jobs_candidate_id_fkey
    foreign key (candidate_id) references auth.users(id),
  drop constraint saved_jobs_job_posting_id_fkey,
  add constraint saved_jobs_job_posting_id_fkey
    foreign key (job_posting_id) references public.job_postings(id);

grant all on public.login_attempts to anon, authenticated;
grant insert, update, delete on public.job_match_analysis to anon, authenticated;
grant update, delete on public.messages to anon, authenticated;
grant insert, update on public.notifications to anon, authenticated;
grant execute on function public.enforce_job_attachment_limit() to anon, authenticated;
grant execute on function public.enqueue_job_match_refresh() to anon, authenticated;
grant execute on function public.guard_terminal_application_messages() to anon, authenticated;

commit;

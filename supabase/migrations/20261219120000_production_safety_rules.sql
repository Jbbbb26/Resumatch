-- Safety rules that production already had from its original setup and that no
-- earlier migration created. Safe to run more than once, and on a database that
-- already has them. Undo: supabase/rollbacks/20261219120000_production_safety_rules_undo.sql

begin;

-- 1. Data rules --------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'applications_candidate_id_job_id_key') then
    alter table public.applications
      add constraint applications_candidate_id_job_id_key unique (candidate_id, job_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'saved_jobs_candidate_job_unique') then
    alter table public.saved_jobs
      add constraint saved_jobs_candidate_job_unique unique (candidate_id, job_posting_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_postings_salary_valid') then
    alter table public.job_postings
      add constraint job_postings_salary_valid check (
        (salary_min is null or salary_min >= 0)
        and (salary_max is null or salary_max >= 0)
        and (salary_min is null or salary_max is null or salary_max >= salary_min)
      );
  end if;
  -- Same rules under production's names.
  if exists (select 1 from pg_constraint where conname = 'applications_interview_mode_check') then
    alter table public.applications
      rename constraint applications_interview_mode_check to applications_interview_mode_valid;
  end if;
  if exists (select 1 from pg_constraint where conname = 'employers_gallery_photos_check') then
    alter table public.employers
      rename constraint employers_gallery_photos_check to employers_gallery_photos_max_5;
  end if;
  if exists (select 1 from pg_constraint where conname = 'job_postings_experience_level_check') then
    alter table public.job_postings
      rename constraint job_postings_experience_level_check to job_postings_experience_level_valid;
  end if;
end $$;

-- 2. What happens to linked rows when an account or job is deleted ----------

alter table public.application_stage_history
  drop constraint if exists application_stage_history_application_id_fkey,
  add constraint application_stage_history_application_id_fkey
    foreign key (application_id) references public.applications(id) on delete cascade,
  drop constraint if exists application_stage_history_changed_by_fkey,
  add constraint application_stage_history_changed_by_fkey
    foreign key (changed_by) references auth.users(id) on delete set null;

alter table public.applications
  drop constraint if exists applications_candidate_id_fkey,
  add constraint applications_candidate_id_fkey
    foreign key (candidate_id) references public.candidate_profiles(id) on delete cascade,
  drop constraint if exists applications_job_id_fkey,
  add constraint applications_job_id_fkey
    foreign key (job_id) references public.job_postings(id) on delete cascade;

alter table public.candidate_profiles
  drop constraint if exists candidate_profiles_id_fkey,
  add constraint candidate_profiles_id_fkey
    foreign key (id) references auth.users(id) on delete cascade;

alter table public.employers
  drop constraint if exists employers_id_fkey,
  add constraint employers_id_fkey
    foreign key (id) references auth.users(id) on delete cascade;

alter table public.job_listing_attachments
  drop constraint if exists job_listing_attachments_job_id_fkey,
  add constraint job_listing_attachments_job_id_fkey
    foreign key (job_id) references public.job_postings(id) on delete cascade;

alter table public.job_match_analysis
  drop constraint if exists job_match_analysis_candidate_id_fkey,
  add constraint job_match_analysis_candidate_id_fkey
    foreign key (candidate_id) references auth.users(id) on delete cascade,
  drop constraint if exists job_match_analysis_job_id_fkey,
  add constraint job_match_analysis_job_id_fkey
    foreign key (job_id) references public.job_postings(id) on delete cascade;

alter table public.job_postings
  drop constraint if exists job_postings_recruiter_id_fkey,
  add constraint job_postings_recruiter_id_fkey
    foreign key (recruiter_id) references auth.users(id) on delete cascade;

alter table public.messages
  drop constraint if exists messages_application_id_fkey,
  add constraint messages_application_id_fkey
    foreign key (application_id) references public.applications(id) on delete cascade,
  drop constraint if exists messages_recipient_id_fkey,
  add constraint messages_recipient_id_fkey
    foreign key (recipient_id) references auth.users(id) on delete cascade,
  drop constraint if exists messages_sender_id_fkey,
  add constraint messages_sender_id_fkey
    foreign key (sender_id) references auth.users(id) on delete cascade;

alter table public.notifications
  drop constraint if exists notifications_application_id_fkey,
  add constraint notifications_application_id_fkey
    foreign key (application_id) references public.applications(id) on delete cascade,
  drop constraint if exists notifications_job_id_fkey,
  add constraint notifications_job_id_fkey
    foreign key (job_id) references public.job_postings(id) on delete cascade,
  drop constraint if exists notifications_user_id_fkey,
  add constraint notifications_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.saved_jobs
  drop constraint if exists saved_jobs_candidate_id_fkey,
  add constraint saved_jobs_candidate_id_fkey
    foreign key (candidate_id) references auth.users(id) on delete cascade,
  drop constraint if exists saved_jobs_job_posting_id_fkey,
  add constraint saved_jobs_job_posting_id_fkey
    foreign key (job_posting_id) references public.job_postings(id) on delete cascade;

-- 3. Browser permissions -----------------------------------------------------
-- The API writes these tables with the service key; the browser does not need to.

revoke all on public.login_attempts from anon, authenticated;
revoke insert, update, delete on public.job_match_analysis from anon, authenticated;
-- Messages are sent with INSERT and marked read through mark_conversation_read().
revoke update, delete on public.messages from anon, authenticated;
-- The browser only marks notifications as read.
revoke insert, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;
-- Trigger functions: never called directly.
revoke execute on function public.enforce_job_attachment_limit() from public, anon, authenticated;
revoke execute on function public.enqueue_job_match_refresh() from public, anon, authenticated;
revoke execute on function public.guard_terminal_application_messages() from public, anon, authenticated;

commit;

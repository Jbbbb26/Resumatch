-- In-app notifications for application changes (BRD FR-NOTIF-01, FR-HL-19).
--
-- This function and its two triggers were created on the hosted databases by hand
-- and never had a migration, so a database built from this folder sent no
-- "new applicant" or "status changed" alerts. The definition below is copied from
-- staging; running it on a database that already has it changes nothing.
--
-- What it writes to public.notifications:
--   * new application         -> recruiter, type 'new_applicant'
--   * re-application          -> recruiter, type 'reapplied'
--   * withdrawal              -> recruiter, type 'withdrawn'
--     (notify_recruiter_on_withdrawal skips its own copy when this one exists)
--   * status change           -> applicant, type 'status_changed'
--   * interview details change -> applicant, type 'interview_updated'
-- The notifications_email_candidate trigger then sends the matching emails.

create or replace function public.notify_application_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_title text;
  v_recruiter_id uuid;
  v_candidate_name text;
  v_status_label text;
  v_extra text := '';
begin
  select j.title, j.recruiter_id into v_job_title, v_recruiter_id
  from public.job_postings j
  where j.id = new.job_id;
  v_job_title := coalesce(nullif(trim(v_job_title), ''), 'a job');

  select coalesce(
           nullif(trim(concat_ws(' ', p."firstName", p."lastName")), ''),
           nullif(split_part(p.email, '@', 1), ''),
           'A candidate')
    into v_candidate_name
  from public.candidate_profiles p
  where p.id = new.candidate_id;
  v_candidate_name := coalesce(v_candidate_name, 'A candidate');

  if tg_op = 'INSERT' then
    if v_recruiter_id is not null then
      insert into public.notifications (user_id, type, title, body, job_id, application_id)
      values (
        v_recruiter_id, 'new_applicant',
        format('New applicant for %s', v_job_title),
        format('%s applied%s.', v_candidate_name,
          case when new.match_score is not null then format(' (%s%% match)', round(new.match_score)) else '' end),
        new.job_id, new.id
      );
    end if;
    return new;
  end if;

  if old.status in ('Rejected', 'Withdrawn') and new.status = 'Applied'
     and new.applied_at is distinct from old.applied_at then
    if v_recruiter_id is not null then
      insert into public.notifications (user_id, type, title, body, job_id, application_id)
      values (
        v_recruiter_id, 'reapplied',
        format('%s re-applied for %s', v_candidate_name, v_job_title),
        case when new.match_score is not null then format('New match score: %s%%.', round(new.match_score)) end,
        new.job_id, new.id
      );
    end if;
    return new;
  end if;

  if new.status = 'Withdrawn' and old.status is distinct from 'Withdrawn' then
    if v_recruiter_id is not null then
      insert into public.notifications (user_id, type, title, body, job_id, application_id)
      values (
        v_recruiter_id, 'withdrawn',
        format('%s withdrew their application', v_candidate_name),
        format('%s is no longer applying for %s.', v_candidate_name, v_job_title),
        new.job_id, new.id
      );
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    v_status_label := case new.status
      when 'Screening' then 'is being screened'
      when 'Interview' then 'moved to the interview stage'
      when 'Offer' then 'has an offer'
      when 'Hired' then 'was successful: you have been hired'
      when 'Rejected' then 'was not selected'
      when 'Applied' then 'was moved back to Applied'
      else format('changed to %s', coalesce(new.status, 'a new status'))
    end;
    if new.status = 'Interview' and new.interview_at is not null then
      v_extra := ' Your interview has been scheduled. Open this notification for the date, time and details.';
    elsif new.status = 'Rejected' and nullif(trim(new.candidate_feedback), '') is not null then
      v_extra := ' The recruiter left you feedback.';
    end if;
    insert into public.notifications (user_id, type, title, body, job_id, application_id)
    values (
      new.candidate_id, 'status_changed',
      format('Application update: %s', v_job_title),
      format('Your application for %s %s.%s', v_job_title, v_status_label, v_extra),
      new.job_id, new.id
    );
    return new;
  end if;

  if new.status = 'Interview' and (
       new.interview_at is distinct from old.interview_at
       or new.interview_mode is distinct from old.interview_mode
       or new.interview_location is distinct from old.interview_location
       or new.interview_notes is distinct from old.interview_notes) then
    insert into public.notifications (user_id, type, title, body, job_id, application_id)
    values (
      new.candidate_id, 'interview_updated',
      format('Interview updated: %s', v_job_title),
      'Your interview details have changed. Open this notification to see the latest date, time and details.',
      new.job_id, new.id
    );
  end if;
  return new;
end;
$$;

revoke all on function public.notify_application_change() from public, anon, authenticated;

drop trigger if exists applications_notify_insert on public.applications;
create trigger applications_notify_insert
after insert on public.applications
for each row execute function public.notify_application_change();

drop trigger if exists applications_notify_update on public.applications;
create trigger applications_notify_update
after update of status, applied_at, interview_at, interview_mode, interview_location, interview_notes
on public.applications
for each row execute function public.notify_application_change();

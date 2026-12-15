-- 1. Pipeline: applicants move forward one stage at a time
--    (Applied → Screening → Interview → Offer → Hired). Rejection is still
--    allowed from any open stage. Replaces the rule that allowed skipping stages.
create or replace function public.enforce_application_stage_progression()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  previous_stage text := lower(coalesce(nullif(old.stage, ''), old.status, 'applied'));
  next_stage text := lower(coalesce(nullif(new.stage, ''), new.status, 'applied'));
  stages text[] := array['applied', 'screening', 'interview', 'offer', 'hired'];
begin
  if old.stage is not distinct from new.stage and old.status is not distinct from new.status then
    return new;
  end if;

  -- The existing reapply flow can restart a withdrawn application when the
  -- candidate submits it again with a fresh application date.
  if lower(coalesce(old.status, '')) in ('withdrawn', 'withdraw', 'rejected') then
    if auth.uid() = old.candidate_id and lower(coalesce(new.status, '')) = 'applied'
       and lower(coalesce(new.stage, '')) = 'applied'
       and new.applied_at is distinct from old.applied_at
       and (lower(old.status) <> 'rejected'
            or coalesce(old.status_updated_at, old.applied_at) <= now() - interval '30 days') then
      return new;
    end if;
    raise exception 'Closed applications cannot move to another stage. Eligible candidates may reapply.';
  end if;

  if previous_stage in ('rejected', 'hired') or lower(coalesce(old.status, '')) = 'hired' then
    raise exception 'This application is closed and cannot move to another stage.';
  end if;

  -- Withdrawal itself is handled by the existing candidate withdrawal flow.
  if lower(coalesce(new.status, '')) = 'withdrawn' then
    return new;
  end if;

  if (lower(coalesce(new.status, '')) = any(stages) or lower(coalesce(new.status, '')) = 'rejected')
     and next_stage <> lower(new.status) then
    raise exception 'Application status and pipeline stage must match.';
  end if;
  if previous_stage = next_stage then
    return new;
  end if;
  if next_stage = 'rejected' and previous_stage in ('applied', 'screening', 'interview', 'offer') then
    return new;
  end if;
  if array_position(stages, next_stage) is null
     or array_position(stages, previous_stage) is null
     or array_position(stages, next_stage) <= array_position(stages, previous_stage) then
    raise exception 'Applicants can only move forward in the pipeline.';
  end if;
  if array_position(stages, next_stage) <> array_position(stages, previous_stage) + 1 then
    raise exception 'Move applicants one stage at a time. The next stage is %.',
      initcap(stages[array_position(stages, previous_stage) + 1]);
  end if;
  return new;
end;
$$;

-- 2. Tell the recruiter (in-app notification) when a candidate withdraws.
--    Deferred to commit so it can see a notification the withdrawal function
--    itself may already have written in the same transaction, and skip a duplicate.
create or replace function public.notify_recruiter_on_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recruiter uuid;
  v_title text;
  v_name text;
begin
  if lower(coalesce(new.status, '')) not in ('withdrawn', 'withdraw')
     or lower(coalesce(old.status, '')) in ('withdrawn', 'withdraw') then
    return null;
  end if;

  select jp.recruiter_id, jp.title into v_recruiter, v_title
  from public.job_postings jp where jp.id = new.job_id;
  if v_recruiter is null then return null; end if;

  if exists (
    select 1 from public.notifications n
    where n.application_id = new.id and n.user_id = v_recruiter and n.type = 'withdrawn'
      and n.created_at > now() - interval '1 minute'
  ) then
    return null;
  end if;

  select nullif(trim(concat_ws(' ', cp."firstName", cp."lastName")), '') into v_name
  from public.candidate_profiles cp where cp.id = new.candidate_id;

  insert into public.notifications(user_id, type, title, body, job_id, application_id)
  values (
    v_recruiter, 'withdrawn', 'Application withdrawn',
    format('%s withdrew their application for %s.', coalesce(v_name, 'A candidate'), coalesce(v_title, 'your job listing')),
    new.job_id, new.id
  );
  return null;
end;
$$;

revoke all on function public.notify_recruiter_on_withdrawal() from public, anon, authenticated;

drop trigger if exists applications_notify_recruiter_withdrawn on public.applications;
create constraint trigger applications_notify_recruiter_withdrawn
after update of status on public.applications
deferrable initially deferred
for each row
when (new.status is distinct from old.status)
execute function public.notify_recruiter_on_withdrawal();

-- 3. Email the recruiter about withdrawals too (the Edge Function checks the
--    recruiter's "application emails" preference before sending).
drop trigger if exists notifications_email_candidate on public.notifications;
create trigger notifications_email_candidate
after insert on public.notifications
for each row when (new.type in ('status_changed', 'interview_updated', 'new_message', 'withdrawn'))
execute function public.email_candidate_notification();

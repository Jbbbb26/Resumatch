-- Apply after the existing pipeline and messaging migrations.
-- Keep stage rules in the database because applications and messages are also
-- written directly through Supabase, outside the Express API.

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
  return new;
end;
$$;

drop trigger if exists guard_application_stage_progression on public.applications;
create trigger guard_application_stage_progression
before update of stage, status on public.applications
for each row execute function public.enforce_application_stage_progression();

create or replace function public.guard_terminal_application_messages()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  application_status text;
  application_stage text;
begin
  if length(btrim(coalesce(new.body, ''))) = 0 or char_length(new.body) > 2000 then
    raise exception 'Message must contain 1 to 2000 characters.';
  end if;
  select lower(status), lower(stage) into application_status, application_stage
  from public.applications where id = new.application_id for share;
  if not found then
    raise exception 'Application not found.';
  end if;
  if application_status in ('rejected', 'withdrawn', 'withdraw', 'hired')
     or application_stage in ('rejected', 'hired') then
    raise exception 'Messaging is read-only for this application.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_terminal_application_messages on public.messages;
create trigger guard_terminal_application_messages
before insert on public.messages
for each row execute function public.guard_terminal_application_messages();

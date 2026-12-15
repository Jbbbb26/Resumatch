-- BRD FR-HL-14 / FR-SEARCH-06 (live application status), and the withdrawal row of
-- the application state table: candidates can withdraw up to and including Offer,
-- and withdrawing is written to the stage history.

-- 1. Candidates can withdraw at Offer too. Hired and Rejected stay closed.
create or replace function public.withdraw_application(p_application_id uuid)
returns public.applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  app public.applications;
begin
  select * into app
  from public.applications a
  where a.id = p_application_id
    and a.deleted_at is null
  for update;

  if not found or app.candidate_id is distinct from auth.uid() then
    raise exception 'Application not found.';
  end if;
  if lower(app.status) = 'withdrawn' then
    return app;
  end if;
  if lower(app.status) not in ('applied', 'screening', 'interview', 'offer') then
    raise exception 'This application can no longer be withdrawn (status: %). Please contact the recruiter.', app.status;
  end if;

  update public.applications
  set status = 'Withdrawn',
      withdrawn_at = now()
  where id = app.id
  returning * into app;
  return app;
end;
$$;

revoke all on function public.withdraw_application(uuid) from public, anon;
grant execute on function public.withdraw_application(uuid) to authenticated;

-- 2. Stage history records withdrawals, and applying again after one. Withdrawing
--    changes only the status: the stage keeps the last stage the candidate reached.
alter table public.application_stage_history
  drop constraint if exists application_stage_history_to_stage_check;
alter table public.application_stage_history
  add constraint application_stage_history_to_stage_check
  check (to_stage in ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'));

create or replace function public.record_application_stage_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  previous_stage text;
  next_stage text := case when lower(new.status) = 'withdrawn' then 'withdrawn' else new.stage end;
begin
  if tg_op = 'UPDATE' then
    previous_stage := case when lower(old.status) = 'withdrawn' then 'withdrawn' else old.stage end;
    if next_stage is not distinct from previous_stage then
      return new;
    end if;
  end if;

  insert into public.application_stage_history (application_id, from_stage, to_stage, changed_by, note)
  values (
    new.id,
    previous_stage,
    next_stage,
    auth.uid(),
    case when next_stage = 'rejected' then new.rejection_reason end
  );
  return new;
end;
$$;

drop trigger if exists applications_record_stage_update on public.applications;
create trigger applications_record_stage_update
after update of stage, status on public.applications
for each row execute function public.record_application_stage_change();

-- Withdrawals made before this migration.
insert into public.application_stage_history (application_id, from_stage, to_stage, changed_by, changed_at)
select a.id, a.stage, 'withdrawn', a.candidate_id, coalesce(a.withdrawn_at, a.status_updated_at, now())
from public.applications a
where lower(a.status) = 'withdrawn'
  and not exists (
    select 1 from public.application_stage_history h
    where h.application_id = a.id and h.to_stage = 'withdrawn'
  );

-- 3. Send application changes to open pages. Row level security still decides who
--    receives each row: the candidate who applied and the recruiter who owns the job.
do $$ begin
  if not exists (select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'applications') then
    alter publication supabase_realtime add table public.applications;
  end if;
end $$;

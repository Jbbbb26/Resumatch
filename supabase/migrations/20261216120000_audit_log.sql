-- BRD FR-ATS-08: one timestamped log of account, job listing and pipeline changes.
--
-- Triggers write the entries, so every way of saving is covered (website, API,
-- Table Editor). Entries cannot be edited or deleted. Only changed fields are
-- stored. Applicant details and email addresses are stored as "[hidden]", so the
-- log shows that they changed but not what they contain.

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,                 -- who made the change; null = made in the Supabase dashboard
  action text not null,          -- for example job.closed
  target_type text not null check (target_type in ('account', 'job', 'application')),
  target_id uuid not null,
  owner_id uuid,                 -- the account that may read this entry
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_owner_created_idx on public.audit_log (owner_id, created_at desc);
create index if not exists audit_log_target_idx on public.audit_log (target_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

drop policy if exists "Account owners can read their audit entries" on public.audit_log;
create policy "Account owners can read their audit entries"
on public.audit_log for select to authenticated
using (owner_id = (select auth.uid()));

create or replace function public.block_audit_log_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit log entries cannot be changed or deleted.';
end $$;

drop trigger if exists audit_log_is_append_only on public.audit_log;
create trigger audit_log_is_append_only
before update or delete or truncate on public.audit_log
for each statement execute function public.block_audit_log_changes();

-- The API saves with the service role after checking that the signed-in user owns
-- the row, so those changes are credited to the owner.
create or replace function public.audit_actor(p_owner uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.uid(), case when auth.role() = 'service_role' then p_owner end)
$$;

create or replace function public.record_audit_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Generated values and timestamps that are not changes made by a person.
  ignored constant text[] := array[
    'id', 'recruiter_id', 'created_at', 'createdAt', 'updated_at', 'job_embedding',
    'resume_embedding', 'resumeVector', 'resume_status', 'last_synced'];
  before_row jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) - ignored end;
  after_row jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) - ignored end;
  full_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  is_job constant boolean := tg_table_name = 'job_postings';
  owner uuid := (full_row ->> case when is_job then 'recruiter_id' else 'id' end)::uuid;
  old_values jsonb;
  new_values jsonb;
  verb text;
begin
  select jsonb_object_agg(f.key, case when f.hidden and f.was <> 'null' then '"[hidden]"'::jsonb else f.was end),
         jsonb_object_agg(f.key, case when f.hidden and f.now <> 'null' then '"[hidden]"'::jsonb else f.now end)
  into old_values, new_values
  from (
    select k.key,
           coalesce(before_row -> k.key, 'null'::jsonb) as was,
           coalesce(after_row -> k.key, 'null'::jsonb) as now,
           k.key = 'email' or (tg_table_name = 'candidate_profiles' and k.key <> 'deleted_at') as hidden
    from jsonb_object_keys(before_row || after_row) as k(key)
  ) f
  where f.was is distinct from f.now;

  if tg_op = 'UPDATE' and old_values is null then
    return null;
  end if;

  verb := case
    when tg_op = 'INSERT' then 'created'
    when tg_op = 'DELETE' then 'permanently_deleted'
    when new_values ? 'deleted_at' then
      case when new_values -> 'deleted_at' = 'null' then 'undeleted' else 'deleted' end
    when is_job and new_values -> 'publication_pending' = 'false' then 'published'
    when is_job and new_values -> 'is_archived' = 'true' then 'archived'
    when is_job and new_values -> 'is_archived' = 'false' then 'restored'
    when is_job and new_values ->> 'hiring_status' = 'closed' then 'closed'
    when is_job and new_values ->> 'hiring_status' = 'open' then 'reopened'
    else 'updated'
  end;

  insert into public.audit_log (actor_id, action, target_type, target_id, owner_id, old_value, new_value)
  values (
    public.audit_actor(owner),
    case when is_job then 'job.' else 'account.' end || verb,
    case when is_job then 'job' else 'account' end,
    (full_row ->> 'id')::uuid,
    owner,
    case when tg_op <> 'INSERT' then old_values end,
    case when tg_op <> 'DELETE' then new_values end
  );
  return null;
end $$;

-- Stage changes are already recorded in application_stage_history; copy each one.
-- The rejection reason is private to the recruiter's notes, so it is left out.
create or replace function public.record_stage_audit_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, target_type, target_id, owner_id, old_value, new_value, created_at)
  select new.changed_by,
         case when new.from_stage is null then 'application.submitted' else 'application.stage_changed' end,
         'application', new.application_id, j.recruiter_id,
         case when new.from_stage is not null then jsonb_build_object('stage', new.from_stage) end,
         jsonb_build_object('stage', new.to_stage),
         new.changed_at
  from public.applications a
  join public.job_postings j on j.id = a.job_id
  where a.id = new.application_id;
  return null;
end $$;

revoke all on function public.record_audit_entry(), public.record_stage_audit_entry(),
  public.block_audit_log_changes(), public.audit_actor(uuid) from public, anon, authenticated;

-- Start the log with the stage changes recorded so far.
insert into public.audit_log (actor_id, action, target_type, target_id, owner_id, old_value, new_value, created_at)
select h.changed_by,
       case when h.from_stage is null then 'application.submitted' else 'application.stage_changed' end,
       'application', h.application_id, j.recruiter_id,
       case when h.from_stage is not null then jsonb_build_object('stage', h.from_stage) end,
       jsonb_build_object('stage', h.to_stage),
       h.changed_at
from public.application_stage_history h
join public.applications a on a.id = h.application_id
join public.job_postings j on j.id = a.job_id
where not exists (select 1 from public.audit_log)
order by h.changed_at, h.id;

drop trigger if exists record_audit_entry on public.job_postings;
create trigger record_audit_entry after insert or update or delete on public.job_postings
for each row execute function public.record_audit_entry();

drop trigger if exists record_audit_entry on public.employers;
create trigger record_audit_entry after insert or update or delete on public.employers
for each row execute function public.record_audit_entry();

drop trigger if exists record_audit_entry on public.candidate_profiles;
create trigger record_audit_entry after insert or update or delete on public.candidate_profiles
for each row execute function public.record_audit_entry();

drop trigger if exists record_stage_audit_entry on public.application_stage_history;
create trigger record_stage_audit_entry after insert on public.application_stage_history
for each row execute function public.record_stage_audit_entry();

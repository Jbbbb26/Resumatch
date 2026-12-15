-- BRD BR-ATS-02: recruiter notes and the internal rejection reason must be hidden
-- from applicants. Applicants can read their own row in applications, so both
-- values move to a table that only the recruiter who owns the job can read.
--
-- Recruiters still save them by updating applications.notes and
-- applications.rejection_reason. A trigger moves the value to the private table,
-- so the two columns are always stored empty.

create table if not exists public.application_private (
  application_id uuid primary key references public.applications(id) on delete cascade,
  notes text,
  rejection_reason text
);

alter table public.application_private enable row level security;
revoke all on public.application_private from anon, authenticated;
grant select on public.application_private to authenticated;

drop policy if exists "Recruiters can read private details of their applicants" on public.application_private;
create policy "Recruiters can read private details of their applicants"
on public.application_private for select to authenticated
using (exists (
  select 1
  from public.applications a
  join public.job_postings j on j.id = a.job_id
  where a.id = application_private.application_id
    and j.recruiter_id = auth.uid()
));

-- Move the existing values.
insert into public.application_private (application_id, notes, rejection_reason)
select id, notes, rejection_reason from public.applications
where notes is not null or rejection_reason is not null
on conflict (application_id) do update
set notes = coalesce(excluded.notes, public.application_private.notes),
    rejection_reason = coalesce(excluded.rejection_reason, public.application_private.rejection_reason);

update public.applications set notes = null, rejection_reason = null
where notes is not null or rejection_reason is not null;

create or replace function public.move_private_application_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Applying again after a rejection starts without the old reason.
  if old.stage = 'rejected' and new.stage is distinct from 'rejected' then
    update public.application_private set rejection_reason = null where application_id = new.id;
  end if;

  if new.notes is not null or new.rejection_reason is not null then
    insert into public.application_private as p (application_id, notes, rejection_reason)
    values (new.id, new.notes, new.rejection_reason)
    on conflict (application_id) do update
    set notes = coalesce(excluded.notes, p.notes),
        rejection_reason = coalesce(excluded.rejection_reason, p.rejection_reason);
    new.notes := null;
    new.rejection_reason := null;
  end if;
  return new;
end;
$$;
revoke all on function public.move_private_application_fields() from public, anon, authenticated;

-- "zz" makes this run last, after the triggers that check the note and the reason.
drop trigger if exists zz_move_private_application_fields on public.applications;
create trigger zz_move_private_application_fields
before update on public.applications
for each row execute function public.move_private_application_fields();

alter table public.applications drop constraint if exists applications_private_fields_empty;
alter table public.applications add constraint applications_private_fields_empty
  check (notes is null and rejection_reason is null);

comment on column public.applications.notes is
  'Write only. Saved to application_private, which applicants cannot read.';
comment on column public.applications.rejection_reason is
  'Write only. Saved to application_private, which applicants cannot read.';

-- The stage history (recruiters only) takes the reason from the private table.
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
    case when next_stage = 'rejected' then
      (select p.rejection_reason from public.application_private p where p.application_id = new.id)
    end
  );
  return new;
end;
$$;

notify pgrst, 'reload schema';

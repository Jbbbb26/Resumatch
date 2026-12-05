-- Candidate accounts can read their applications but cannot update them.
-- SELECT ... FOR SHARE in the original invoker trigger therefore hid the row
-- under RLS and rejected an open conversation as "Application not found."
-- The table owner can lock the row; check the caller's participation explicitly.
create or replace function public.guard_terminal_application_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  application_status text;
  application_stage text;
  candidate_id uuid;
  recruiter_id uuid;
begin
  if length(btrim(coalesce(new.body, ''))) = 0 or char_length(new.body) > 2000 then
    raise exception 'Message must contain 1 to 2000 characters.';
  end if;

  select lower(a.status), lower(a.stage), a.candidate_id, j.recruiter_id
  into application_status, application_stage, candidate_id, recruiter_id
  from public.applications a
  join public.job_postings j on j.id = a.job_id
  where a.id = new.application_id
  for share of a;
  if not found or auth.uid() is null or
     (auth.uid() is distinct from candidate_id and auth.uid() is distinct from recruiter_id) then
    raise exception 'This conversation is not available.';
  end if;
  if application_status in ('rejected', 'withdrawn', 'withdraw', 'hired')
     or application_stage in ('rejected', 'hired') then
    raise exception 'Messaging is read-only for this application.';
  end if;
  return new;
end;
$$;

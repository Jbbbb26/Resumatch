-- Existing rejected applications remain readable. This guard applies to new
-- transitions only and cannot be bypassed by writing directly to Supabase.
create or replace function public.require_rejection_reason()
returns trigger language plpgsql set search_path = public as $$
begin
  if (lower(coalesce(new.stage, '')) = 'rejected' or lower(coalesce(new.status, '')) = 'rejected')
     and lower(coalesce(old.stage, '')) <> 'rejected'
     and lower(coalesce(old.status, '')) <> 'rejected'
     and coalesce(new.rejection_reason, '') not in
       ('qualifications', 'experience', 'position_filled', 'application_incomplete', 'other') then
    raise exception 'Choose a standard rejection reason before rejecting this applicant.';
  end if;
  return new;
end;
$$;

drop trigger if exists require_rejection_reason on public.applications;
create trigger require_rejection_reason
before update of stage, status, rejection_reason on public.applications
for each row execute function public.require_rejection_reason();

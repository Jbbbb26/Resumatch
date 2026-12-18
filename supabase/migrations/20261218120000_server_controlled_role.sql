-- Server-controlled account role (BRD FR-AUTH-06, NFR-HL-13).
--
-- The role used to live only in user_metadata, which a signed-in user can change
-- with their own session. An applicant could switch themselves to recruiter,
-- skip the work-email rule, create a company and post jobs.
--
-- From now on the role that counts is app_metadata.role. Only the server (the
-- service key or this database) can write app_metadata.
--   * Email sign-up: the role chosen on the sign-up form is copied into
--     app_metadata once, when the account is created (trigger below).
--   * Google sign-up: the account is created without a role; the API sets it
--     once through POST /api/account/role, after the work-email check.
--   * Changing user_metadata.role later changes nothing.
--
-- Run this before deploying the API and web app that read app_metadata.role.

-- 1. The caller's role, read from auth.users so it is current even when the
--    session token was issued before the role was set.
create or replace function public.account_role(p_user_id uuid default auth.uid())
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.raw_app_meta_data->>'role'
  from auth.users u
  where u.id = p_user_id
$$;

revoke all on function public.account_role(uuid) from public, anon;
grant execute on function public.account_role(uuid) to authenticated, service_role;

-- 2. Copy the sign-up role into app_metadata when the account is created.
create or replace function public.set_initial_account_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  chosen text := new.raw_user_meta_data->>'role';
begin
  if chosen in ('job_seeker', 'recruiter')
     and coalesce(new.raw_app_meta_data->>'role', '') = '' then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', chosen);
  end if;
  return new;
end;
$$;

revoke all on function public.set_initial_account_role() from public, anon, authenticated;

drop trigger if exists set_initial_account_role on auth.users;
create trigger set_initial_account_role
  before insert on auth.users
  for each row execute function public.set_initial_account_role();

-- 3. Existing accounts keep the role they have now. (Checked on staging before
--    writing this: every account's role matches its profile rows.)
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object('role', raw_user_meta_data->>'role')
where raw_user_meta_data->>'role' in ('job_seeker', 'recruiter')
  and coalesce(raw_app_meta_data->>'role', '') = '';

-- 4. Only accounts with the matching role may create these rows themselves.
--    (The API uses the service key, which is not affected.)
drop policy if exists "Users can insert their own employer profile" on public.employers;
create policy "Users can insert their own employer profile"
  on public.employers for insert to authenticated
  with check (auth.uid() = id and public.account_role() = 'recruiter');

drop policy if exists "Users can insert their own candidate profile" on public.candidate_profiles;
create policy "Users can insert their own candidate profile"
  on public.candidate_profiles for insert to authenticated
  with check (auth.uid() = id and public.account_role() = 'job_seeker');

drop policy if exists "Recruiters can create their own job postings" on public.job_postings;
create policy "Recruiters can create their own job postings"
  on public.job_postings for insert to authenticated
  with check (auth.uid() = recruiter_id and public.account_role() = 'recruiter');

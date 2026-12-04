-- Existing policies do not protect these tables until RLS is enabled.
-- Public job and company pages continue to use their narrow SECURITY DEFINER RPCs.
alter table public.candidate_profiles enable row level security;
alter table public.employers enable row level security;
alter table public.job_postings enable row level security;

-- The old authenticated read policy exposed private employer contact fields.
drop policy if exists "Authenticated users can read company names" on public.employers;
-- The existing "Employers view own profile" policy retains owner access.

-- The older policy exposed archived jobs to any authenticated user.
drop policy if exists "Authenticated users can view active job postings" on public.job_postings;

-- Keep closed listings visible to signed-in candidates who already have links,
-- while hiding archived and unpublished listings from general discovery.
drop policy if exists "Authenticated users can read non-archived job postings" on public.job_postings;
create policy "Authenticated users can read non-archived job postings"
on public.job_postings for select to authenticated
using (
  recruiter_id = (select auth.uid())
  or (status = 'active' and is_archived = false)
);

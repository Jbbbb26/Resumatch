alter table public.job_postings
  add column if not exists required_skills text[] not null default '{}',
  add column if not exists preferred_skills text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'job_required_skills_limit') then
    alter table public.job_postings add constraint job_required_skills_limit
      check (cardinality(required_skills) <= 30);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_preferred_skills_limit') then
    alter table public.job_postings add constraint job_preferred_skills_limit
      check (cardinality(preferred_skills) <= 30);
  end if;
end;
$$;

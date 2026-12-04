-- Keep paged discovery and applicant views responsive as the tables grow.
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create index if not exists job_postings_active_created_idx
  on public.job_postings(created_at desc, id)
  where status = 'active' and is_archived = false;
create index if not exists job_postings_active_salary_idx
  on public.job_postings(salary_max desc, id)
  where status = 'active' and is_archived = false;
create index if not exists job_postings_title_trgm_idx
  on public.job_postings using gin (title extensions.gin_trgm_ops)
  where status = 'active' and is_archived = false;
create index if not exists job_postings_description_trgm_idx
  on public.job_postings using gin (description extensions.gin_trgm_ops)
  where status = 'active' and is_archived = false;
create index if not exists job_postings_requirements_trgm_idx
  on public.job_postings using gin (requirements extensions.gin_trgm_ops)
  where status = 'active' and is_archived = false;
create index if not exists job_postings_location_trgm_idx
  on public.job_postings using gin (location extensions.gin_trgm_ops)
  where status = 'active' and is_archived = false;

create index if not exists applications_candidate_applied_idx
  on public.applications(candidate_id, applied_at desc, id);
create index if not exists applications_job_rank_idx
  on public.applications(job_id, match_score desc, applied_at desc)
  where status <> 'Withdrawn';
create index if not exists messages_application_created_idx
  on public.messages(application_id, created_at desc);

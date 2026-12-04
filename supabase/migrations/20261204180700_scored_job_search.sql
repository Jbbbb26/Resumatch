-- Filter before pagination using only this candidate's current, stored 85/15 scores.
-- Unscored jobs do not appear when a minimum match is requested.
create or replace function public.search_candidate_scored_jobs(
  p_keyword text default '', p_location text default '',
  p_work_types text[] default '{}', p_employment_types text[] default '{}',
  p_experience_level text default '', p_category text default '',
  p_salary_min integer default null, p_salary_max integer default null,
  p_posted_after timestamptz default null, p_sort text default 'newest',
  p_min_match integer default 0, p_hide_unmet boolean default false,
  p_offset integer default 0, p_limit integer default 21
)
returns table (
  id uuid, recruiter_id uuid, title text, location text, work_type text,
  employment_type text, experience_level text, job_category text,
  salary_min integer, salary_max integer, description text, requirements text,
  required_skills text[], preferred_skills text[],
  created_at timestamptz, status text, hiring_status text, is_archived boolean,
  company_name text, match_analysis jsonb
)
language sql stable security definer set search_path = '' as $$
  select j.id, j.recruiter_id, j.title, j.location, j.work_type,
    j.employment_type, j.experience_level, j.job_category,
    j.salary_min, j.salary_max, j.description, j.requirements,
    j.required_skills, j.preferred_skills,
    j.created_at, j.status, j.hiring_status, j.is_archived,
    coalesce(nullif(trim(e."companyName"), ''), 'Company name not provided'),
    jsonb_build_object(
      'score', m.score, 'coverage', m.coverage,
      'overallSimilarity', m.overall_similarity,
      'requirements', m.requirements, 'computedAt', m.computed_at
    )
  from public.job_match_analysis m
  join public.candidate_profiles p on p.id = m.candidate_id
  join public.job_postings j on j.id = m.job_id
  left join public.employers e on e.id = j.recruiter_id
  where m.candidate_id = (select auth.uid())
    and p.resume_embedding is not null
    and m.computed_at >= coalesce(p.last_synced, '-infinity'::timestamptz)
    and not exists (select 1 from public.job_match_refresh_queue q where q.job_id = j.id)
    and j.status = 'active' and j.is_archived = false
    and m.score >= greatest(0, least(p_min_match, 100))
    and (not p_hide_unmet or not exists (
      select 1 from jsonb_array_elements(coalesce(m.requirements::jsonb, '[]'::jsonb)) requirement_item
      where requirement_item->>'source' = 'requirement' and requirement_item->>'status' = 'missing'
    ))
    and (nullif(trim(p_keyword), '') is null or
      j.title ilike '%' || left(trim(p_keyword), 100) || '%' or
      j.description ilike '%' || left(trim(p_keyword), 100) || '%' or
      j.requirements ilike '%' || left(trim(p_keyword), 100) || '%' or
      e."companyName" ilike '%' || left(trim(p_keyword), 100) || '%')
    and (nullif(trim(p_location), '') is null or
      j.location ilike '%' || left(trim(p_location), 100) || '%' or
      j.work_type ilike '%' || left(trim(p_location), 100) || '%')
    and (cardinality(p_work_types) = 0 or j.work_type = any(p_work_types))
    and (cardinality(p_employment_types) = 0 or j.employment_type = any(p_employment_types))
    and (nullif(p_experience_level, '') is null or j.experience_level = p_experience_level)
    and (nullif(p_category, '') is null or j.job_category = p_category)
    and (p_salary_min is null or coalesce(j.salary_max, j.salary_min) >= p_salary_min)
    and (p_salary_max is null or coalesce(j.salary_min, j.salary_max) <= p_salary_max)
    and (p_posted_after is null or j.created_at >= p_posted_after)
  order by case when p_sort = 'salary' then coalesce(j.salary_max, j.salary_min) end desc nulls last,
    j.created_at desc, j.id
  limit least(greatest(p_limit, 1), 51) offset greatest(p_offset, 0);
$$;

revoke all on function public.search_candidate_scored_jobs(text,text,text[],text[],text,text,integer,integer,timestamptz,text,integer,boolean,integer,integer) from public, anon;
grant execute on function public.search_candidate_scored_jobs(text,text,text[],text[],text,text,integer,integer,timestamptz,text,integer,boolean,integer,integer) to authenticated;

create index if not exists job_match_analysis_candidate_score_idx
  on public.job_match_analysis(candidate_id, score desc, job_id);

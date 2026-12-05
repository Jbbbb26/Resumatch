-- Resume parsing saves education both in resume_data and in the profile column
-- used by existing profile and application reads. Staging lacked this column.
alter table public.candidate_profiles
  add column if not exists education jsonb not null default '[]'::jsonb;

update public.candidate_profiles
set education = resume_data->'education'
where education = '[]'::jsonb
  and jsonb_typeof(resume_data->'education') = 'array';

-- Applicant profile photos (BRD BR-PROF-04, FR-PROF-01).
-- Files live in a private bucket under <user id>/..., so each applicant can only
-- add, replace or delete their own. Recruiters can view the photo of people who
-- applied to their jobs, the same rule as candidate_profiles.
alter table public.candidate_profiles add column if not exists avatar_path text;

alter table public.candidate_profiles drop constraint if exists candidate_profiles_avatar_path_own_folder;
alter table public.candidate_profiles add constraint candidate_profiles_avatar_path_own_folder
  check (avatar_path is null or starts_with(avatar_path, id::text || '/'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Applicants view own profile photo" on storage.objects;
create policy "Applicants view own profile photo" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Applicants add own profile photo" on storage.objects;
create policy "Applicants add own profile photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Applicants replace own profile photo" on storage.objects;
create policy "Applicants replace own profile photo" on storage.objects for update to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Applicants delete own profile photo" on storage.objects;
create policy "Applicants delete own profile photo" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- objects.name is qualified: job_postings and applications must not capture it.
drop policy if exists "Recruiters view applicant profile photos" on storage.objects;
create policy "Recruiters view applicant profile photos" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos' and exists (
    select 1 from public.applications a
    join public.job_postings j on j.id = a.job_id
    where a.candidate_id::text = (storage.foldername(objects.name))[1]
      and j.recruiter_id = auth.uid()
  ));

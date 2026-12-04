-- Resume uploads now use immutable versions/<candidate-id>/<file>.pdf paths.
-- Keep versions private while allowing their owner and the recruiter on a
-- submitted application to download the exact shared file.
drop policy if exists "Read submitted resume versions" on storage.objects;
create policy "Read submitted resume versions" on storage.objects
  for select to authenticated using (
    bucket_id = 'resumes'
    and name like 'versions/%'
    and (
      split_part(name, '/', 2) = auth.uid()::text
      or exists (
        select 1 from public.applications a
        join public.job_postings j on j.id = a.job_id
        where j.recruiter_id = auth.uid()
          and a.applicant_details->>'resumeFilePath' = storage.objects.name
      )
    )
  );

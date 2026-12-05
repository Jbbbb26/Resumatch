-- Uploaded versions are immutable to clients. Recruiters can read only versions
-- attached to an application for their own listing.
update storage.buckets set public = false where id = 'resumes';

create or replace function public.can_read_resume_version(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select split_part(p_path, '/', 2) = auth.uid()::text or exists (
    select 1 from public.applications a join public.job_postings j on j.id = a.job_id
    where j.recruiter_id = auth.uid() and a.applicant_details->>'resumeFilePath' = p_path
  );
$$;
revoke all on function public.can_read_resume_version(text) from public;
grant execute on function public.can_read_resume_version(text) to authenticated, anon;

drop policy if exists "Read submitted resume versions" on storage.objects;
create policy "Read submitted resume versions" on storage.objects
  for select to authenticated using (
    bucket_id = 'resumes' and name like 'versions/%' and public.can_read_resume_version(name)
  );
drop policy if exists "Limit reads of resume versions" on storage.objects;
create policy "Limit reads of resume versions" on storage.objects as restrictive
  for select to authenticated, anon using (
    bucket_id <> 'resumes' or name not like 'versions/%' or public.can_read_resume_version(name)
  );
drop policy if exists "Reserve resume version uploads for service" on storage.objects;
create policy "Reserve resume version uploads for service" on storage.objects as restrictive
  for insert to authenticated, anon with check (bucket_id <> 'resumes' or name not like 'versions/%');
drop policy if exists "Reserve resume version updates for service" on storage.objects;
create policy "Reserve resume version updates for service" on storage.objects as restrictive
  for update to authenticated, anon
  using (bucket_id <> 'resumes' or name not like 'versions/%')
  with check (bucket_id <> 'resumes' or name not like 'versions/%');
drop policy if exists "Reserve resume version deletion for service" on storage.objects;
create policy "Reserve resume version deletion for service" on storage.objects as restrictive
  for delete to authenticated, anon using (bucket_id <> 'resumes' or name not like 'versions/%');

create or replace function public.submit_reviewed_application(
  p_candidate_id uuid,
  p_job_id uuid,
  p_match_score numeric,
  p_applicant_details jsonb
)
returns public.applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  app public.applications;
  v_candidate_id uuid := p_candidate_id;
  saved_resume jsonb;
begin
  if v_candidate_id is null
     or not exists (
       select 1 from auth.users u
       where u.id = v_candidate_id
         and u.email_confirmed_at is not null
         and exists (select 1 from public.candidate_profiles p where p.id = u.id)
     ) then
    raise exception 'Only signed-in candidates can apply.';
  end if;

  if p_match_score is null or p_match_score not between 0 and 100
     or p_applicant_details->'shareConsent' is distinct from 'true'::jsonb
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'resumes'
         and name = p_applicant_details->>'resumeFilePath'
         and name like 'versions/' || v_candidate_id::text || '/%'
     ) then
    raise exception 'Review your application and upload a valid resume before applying.';
  end if;

  select resume_data::jsonb into saved_resume from public.candidate_profiles
    where id = v_candidate_id for share;
  if saved_resume ? 'activeFile'
     and (saved_resume->'activeFile'->>'name') is distinct from (p_applicant_details->>'resumeFilePath') then
    raise exception 'Your active resume changed. Reopen the application to review it again.';
  end if;

  -- Existing stage guards and audit triggers use the candidate as the actor.
  perform set_config('request.jwt.claim.sub', v_candidate_id::text, true);

  if not exists (
    select 1 from public.job_postings j
    where j.id = p_job_id
      and coalesce(j.status, 'active') = 'active'
      and coalesce(j.is_archived, false) = false
      and coalesce(j.hiring_status, 'open') = 'open'
    for share
  ) then
    raise exception 'This position is no longer accepting applications.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_candidate_id::text || p_job_id::text, 0));

  select * into app
  from public.applications a
  where a.candidate_id = v_candidate_id
    and a.job_id = p_job_id
  for update;

  if found then
    if lower(coalesce(app.status, '')) not in ('withdrawn', 'rejected') then
      raise exception 'You already have an active application for this position.';
    end if;
    if lower(app.status) = 'rejected'
       and coalesce(app.status_updated_at, app.applied_at) + interval '30 days' > now() then
      raise exception 'You can re-apply after the 30-day cooldown.';
    end if;

    update public.applications
    set status = 'Applied',
        applied_at = now(),
        match_score = coalesce(p_match_score, match_score),
        applicant_details = p_applicant_details,
        stage = 'applied',
        rejection_reason = null,
        withdrawn_at = null,
        candidate_feedback = null,
        interview_at = null,
        interview_mode = null,
        interview_location = null,
        interview_notes = null
    where id = app.id
    returning * into app;
    return app;
  end if;

  insert into public.applications (
    candidate_id, job_id, match_score, status, applicant_details
  )
  values (
    v_candidate_id, p_job_id, coalesce(p_match_score, 0), 'Applied', p_applicant_details
  )
  returning * into app;

  return app;
end;
$$;


revoke all on function public.submit_reviewed_application(uuid, uuid, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.submit_reviewed_application(uuid, uuid, numeric, jsonb) to service_role;
revoke execute on function public.apply_to_job(uuid, numeric, jsonb) from public, anon, authenticated;
revoke execute on function public.reapply_to_job(uuid, numeric) from public, anon, authenticated;
revoke insert on public.applications from anon, authenticated;

create or replace function public.guard_reviewed_application_fields()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.role() in ('authenticated', 'anon') and
      (old.match_score is distinct from new.match_score or
       old.applicant_details is distinct from new.applicant_details or
       old.job_id is distinct from new.job_id or old.candidate_id is distinct from new.candidate_id) then
    raise exception 'Application submission fields cannot be changed.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_reviewed_application_fields on public.applications;
create trigger guard_reviewed_application_fields before update on public.applications
  for each row execute function public.guard_reviewed_application_fields();

-- Manual profile edits replace the JSON document. Keep the stored resume
-- reference unless the save explicitly changes or clears it.
create or replace function public.preserve_active_resume_reference()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.resume_data::jsonb ? 'activeFile' and not (coalesce(new.resume_data::jsonb, '{}'::jsonb) ? 'activeFile') then
    new.resume_data := coalesce(new.resume_data::jsonb, '{}'::jsonb)
      || jsonb_build_object('activeFile', old.resume_data::jsonb->'activeFile');
  end if;
  return new;
end;
$$;
drop trigger if exists preserve_active_resume_reference on public.candidate_profiles;
create trigger preserve_active_resume_reference before update of resume_data on public.candidate_profiles
  for each row execute function public.preserve_active_resume_reference();

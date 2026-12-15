-- Soft delete: deleting an account, job listing or application, from the app or
-- from the Supabase Table Editor, keeps the row and fills in deleted_at.
--   Restore a row:          update public.<table> set deleted_at = null where id = '...';
--   Really erase rows:      select public.permanently_delete('<table>', array['...']::uuid[]);
-- Also records when each of these rows last changed (updated_at).

alter table public.candidate_profiles add column if not exists deleted_at timestamptz, add column if not exists updated_at timestamptz;
alter table public.employers          add column if not exists deleted_at timestamptz, add column if not exists updated_at timestamptz;
alter table public.job_postings       add column if not exists deleted_at timestamptz, add column if not exists updated_at timestamptz;
alter table public.applications       add column if not exists deleted_at timestamptz, add column if not exists updated_at timestamptz;

-- Start updated_at from the dates already on each row. Triggers are paused so this
-- sends no notifications and rechecks no old records.
alter table public.candidate_profiles disable trigger user;
alter table public.employers          disable trigger user;
alter table public.job_postings       disable trigger user;
alter table public.applications       disable trigger user;
update public.candidate_profiles set updated_at = greatest("createdAt", last_synced) where updated_at is null;
update public.employers          set updated_at = "createdAt" where updated_at is null;
update public.job_postings       set updated_at = greatest(created_at, closed_at, archived_at) where updated_at is null;
update public.applications       set updated_at = coalesce(greatest(applied_at, status_updated_at, stage_updated_at), now()) where updated_at is null;
alter table public.candidate_profiles enable trigger user;
alter table public.employers          enable trigger user;
alter table public.job_postings       enable trigger user;
alter table public.applications       enable trigger user;

alter table public.candidate_profiles alter column updated_at set default now(), alter column updated_at set not null;
alter table public.employers          alter column updated_at set default now(), alter column updated_at set not null;
alter table public.job_postings       alter column updated_at set default now(), alter column updated_at set not null;
alter table public.applications       alter column updated_at set default now(), alter column updated_at set not null;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Turns a delete into an update of deleted_at. Runs as the owner so that the
-- access rules below do not block it; the delete itself was already allowed.
create or replace function public.soft_delete_row()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.permanent_delete', true) = 'on' then
    return old;
  end if;
  execute format('update public.%I set deleted_at = now() where id = $1 and deleted_at is null', tg_table_name) using old.id;
  return null;
end $$;

-- Emptying a whole table would skip the trigger above.
create or replace function public.block_truncate()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'public.% keeps its deleted rows. Delete rows instead of truncating the table.', tg_table_name;
end $$;

-- A deleted job is always archived and closed, so every search and public page leaves it out.
create or replace function public.keep_deleted_job_closed()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then
    new.is_archived := true;
    new.archived_at := coalesce(new.archived_at, now());
    new.hiring_status := 'closed';
    new.closed_at := coalesce(new.closed_at, now());
  end if;
  return new;
end $$;

-- A deleted company stops hiring. If it is restored, its jobs can be restored from the archive.
create or replace function public.archive_deleted_company_jobs()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.job_postings
    set is_archived = true, archived_at = now(), hiring_status = 'closed', closed_at = coalesce(closed_at, now())
    where recruiter_id = new.id and not is_archived;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['candidate_profiles', 'employers', 'job_postings', 'applications'] loop
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('drop trigger if exists soft_delete_row on public.%I', t);
    execute format('create trigger soft_delete_row before delete on public.%I for each row execute function public.soft_delete_row()', t);
    execute format('drop trigger if exists block_truncate on public.%I', t);
    execute format('create trigger block_truncate before truncate on public.%I for each statement execute function public.block_truncate()', t);
    -- Restrictive: applies on top of every existing rule, so the app never sees deleted rows.
    execute format('drop policy if exists "Hide deleted rows" on public.%I', t);
    execute format('create policy "Hide deleted rows" on public.%I as restrictive for all to anon, authenticated using (deleted_at is null) with check (deleted_at is null)', t);
  end loop;
end $$;

drop trigger if exists keep_deleted_job_closed on public.job_postings;
create trigger keep_deleted_job_closed before update on public.job_postings
  for each row execute function public.keep_deleted_job_closed();
drop trigger if exists archive_deleted_company_jobs on public.employers;
create trigger archive_deleted_company_jobs after update on public.employers
  for each row execute function public.archive_deleted_company_jobs();

-- A deleted application no longer blocks applying to the same job again.
drop index if exists public.applications_candidate_job_unique;
create unique index applications_candidate_job_unique on public.applications (candidate_id, job_id) where deleted_at is null;

-- The API server uses this to refuse deleted accounts.
create or replace function public.account_is_deleted(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.candidate_profiles where id = p_user_id and deleted_at is not null)
      or exists (select 1 from public.employers where id = p_user_id and deleted_at is not null);
$$;

-- For a real erasure request, and for resetting the demo data.
create or replace function public.permanently_delete(p_table text, p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  if p_table not in ('candidate_profiles', 'employers', 'job_postings', 'applications') then
    raise exception 'Rows of % are not soft deleted.', p_table;
  end if;
  perform set_config('app.permanent_delete', 'on', true);
  execute format('delete from public.%I where id = any($1)', p_table) using p_ids;
  get diagnostics removed = row_count;
  perform set_config('app.permanent_delete', 'off', true);
  return removed;
end $$;

revoke all on function public.touch_updated_at(), public.soft_delete_row(), public.block_truncate(), public.keep_deleted_job_closed(),
  public.archive_deleted_company_jobs(), public.account_is_deleted(uuid), public.permanently_delete(text, uuid[]) from public, anon, authenticated;
grant execute on function public.account_is_deleted(uuid), public.permanently_delete(text, uuid[]) to service_role;

-- These functions skip the access rules, so they must leave out deleted rows themselves.
-- Only the lines that mention deleted_at are new.
CREATE OR REPLACE FUNCTION public.get_public_company(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'company', (
      select jsonb_object_agg(field.key, field.value)
      from jsonb_each(to_jsonb(e)) as field
      where field.key = any (array[
        'id', 'companyName', 'description', 'about', 'industry', 'size', 'company_size',
        'location', 'website', 'benefits', 'reviews', 'logo_url', 'logo', 'logoUrl',
        'companyLogo', 'company_logo_url', 'gallery_photos', 'photos'
      ])
    ),
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', j.id,
        'title', j.title,
        'description', j.description,
        'location', j.location,
        'work_type', j.work_type,
        'employment_type', j.employment_type,
        'created_at', j.created_at,
        'status', j.status,
        'hiring_status', j.hiring_status,
        'is_archived', j.is_archived
      ) order by j.created_at desc)
      from public.job_postings j
      where j.recruiter_id = e.id
        and coalesce(j.status, 'active') = 'active'
        and coalesce(j.hiring_status, 'open') = 'open'
        and coalesce(j.is_archived, false) = false
    ), '[]'::jsonb)
  )
  from public.employers e
  where e.id = p_company_id
    and e.deleted_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_employers(p_company_ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'companyName', e."companyName",
    'website', e.website,
    'industry', e.industry,
    'size', e.size,
    'location', e.location,
    'description', e.description,
    'logo_url', e.logo_url
  )), '[]'::jsonb)
  from public.employers e
  where e.id = any(p_company_ids)
    and e.deleted_at is null
    and cardinality(p_company_ids) <= 100;
$function$;

CREATE OR REPLACE FUNCTION public.list_conversations(p_application_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(application_id uuid, job_id uuid, job_title text, application_status text, my_role text, other_user_id uuid, other_name text, last_message text, last_message_at timestamp with time zone, last_sender_id uuid, unread_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with mine as (
    select a.id, a.job_id, a.status, a.candidate_id, j.title, j.recruiter_id,
           case when a.candidate_id = auth.uid() then 'candidate' else 'recruiter' end as my_role
    from public.applications a
    join public.job_postings j on j.id = a.job_id
    where (a.candidate_id = auth.uid() or j.recruiter_id = auth.uid())
      and a.deleted_at is null
      and (p_application_id is null or a.id = p_application_id)
  ),
  last_msg as (
    select distinct on (m.application_id) m.application_id, m.body, m.created_at, m.sender_id
    from public.messages m
    join mine on mine.id = m.application_id
    order by m.application_id, m.created_at desc
  ),
  unread as (
    select m.application_id, count(*)::integer as n
    from public.messages m
    join mine on mine.id = m.application_id
    where m.recipient_id = auth.uid() and m.read_at is null
    group by m.application_id
  )
  select
    mine.id,
    mine.job_id,
    mine.title,
    mine.status,
    mine.my_role,
    case when mine.my_role = 'candidate' then mine.recruiter_id else mine.candidate_id end,
    case when mine.my_role = 'candidate'
      then coalesce(nullif(btrim(e."companyName"), ''), 'Recruiter')
      else coalesce(nullif(btrim(concat_ws(' ', p."firstName", p."lastName")), ''), split_part(p.email, '@', 1), 'Candidate')
    end,
    lm.body,
    lm.created_at,
    lm.sender_id,
    coalesce(u.n, 0)
  from mine
  left join last_msg lm on lm.application_id = mine.id
  left join unread u on u.application_id = mine.id
  left join public.employers e on e.id = mine.recruiter_id
  left join public.candidate_profiles p on p.id = mine.candidate_id
  where p_application_id is not null or lm.application_id is not null
  order by lm.created_at desc nulls last;
$function$;

CREATE OR REPLACE FUNCTION public.submit_reviewed_application(p_candidate_id uuid, p_job_id uuid, p_match_score numeric, p_applicant_details jsonb)
 RETURNS applications
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
         and exists (select 1 from public.candidate_profiles p where p.id = u.id and p.deleted_at is null)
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
    and a.deleted_at is null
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
$function$;

alter table public.job_postings add column if not exists publication_pending boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'unpublished_drafts_are_hidden') then
    alter table public.job_postings add constraint unpublished_drafts_are_hidden
      check (not publication_pending or (is_archived is true and hiring_status = 'closed'));
  end if;
end $$;

create or replace function public.enforce_job_attachment_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.job_id = old.job_id then return new; end if;
  -- Serialize additions to the same listing, including uploads from separate tabs.
  perform 1 from public.job_postings where id = new.job_id for update;
  if (select count(*) from public.job_listing_attachments where job_id = new.job_id) >= 3 then
    raise exception 'You can attach up to three files to a listing.';
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_job_attachment_limit on public.job_listing_attachments;
create trigger enforce_job_attachment_limit before insert or update of job_id
  on public.job_listing_attachments for each row execute function public.enforce_job_attachment_limit();

create or replace function public.validate_hiring_details()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.candidate_feedback is distinct from old.candidate_feedback)
     and char_length(new.candidate_feedback) > 1000 then
    raise exception 'Feedback must be 1000 characters or fewer.';
  end if;
  if (tg_op = 'INSERT' or new.notes is distinct from old.notes)
     and char_length(new.notes) > 2000 then
    raise exception 'Recruiter notes must be 2000 characters or fewer.';
  end if;

  if (tg_op = 'INSERT' or new.stage is distinct from old.stage
      or new.interview_at is distinct from old.interview_at
      or new.interview_mode is distinct from old.interview_mode
      or new.interview_location is distinct from old.interview_location
      or new.interview_notes is distinct from old.interview_notes)
     and (new.stage = 'interview' or (tg_op = 'UPDATE' and new.interview_at is not null
      and (new.interview_at, new.interview_mode, new.interview_location, new.interview_notes)
          is distinct from (old.interview_at, old.interview_mode, old.interview_location, old.interview_notes))) then
    if new.interview_at is null or new.interview_at <= now() then
      raise exception 'Choose a future interview date and time.';
    end if;
    if new.interview_mode is null or new.interview_mode not in ('Video call', 'In person', 'Phone call') then
      raise exception 'Choose a valid interview format.';
    end if;
    if char_length(new.interview_notes) > 1000 or char_length(new.interview_location) > 300 then
      raise exception 'The interview message or location is too long.';
    end if;
    if new.interview_mode = 'Video call' and coalesce(new.interview_location, '') !~* '^https?://[^[:space:]/]+'
       or new.interview_mode = 'In person' and nullif(btrim(coalesce(new.interview_location, '')), '') is null
       or new.interview_mode = 'Phone call' and new.interview_location is not null
         and (new.interview_location !~ '^\+?[0-9() .-]+$'
              or char_length(regexp_replace(new.interview_location, '[^0-9]', '', 'g')) not between 7 and 15) then
      raise exception 'Enter a valid meeting link, address, or phone number for the interview format.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists validate_hiring_details on public.applications;
create trigger validate_hiring_details before insert or update on public.applications
  for each row execute function public.validate_hiring_details();

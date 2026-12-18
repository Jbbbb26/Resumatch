-- pgvector does not define = for vector values. Comparing their stable text
-- representations preserves null-safe change detection for the refresh queue.
create or replace function public.enqueue_job_match_refresh()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'active' and new.is_archived is false and (
    new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.requirements is distinct from old.requirements
    or new.required_skills is distinct from old.required_skills
    or new.preferred_skills is distinct from old.preferred_skills
    or new.job_embedding::text is distinct from old.job_embedding::text
    or old.status is distinct from new.status
    or old.is_archived is distinct from new.is_archived
  ) then
    insert into public.job_match_refresh_queue (job_id) values (new.id)
    on conflict (job_id) do update set
      generation = public.job_match_refresh_queue.generation + 1,
      attempts = 0,
      next_attempt_at = now(),
      updated_at = now();
  end if;
  return new;
end;
$$;

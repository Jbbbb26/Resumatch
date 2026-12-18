-- The trigger records edits in the same transaction as the job update.
-- A generation prevents a worker finishing an older edit from clearing a newer one.
create table if not exists public.job_match_refresh_queue (
  job_id uuid primary key references public.job_postings(id) on delete cascade,
  generation bigint not null default 1,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists job_match_refresh_due_idx
  on public.job_match_refresh_queue (next_attempt_at, lease_until);

alter table public.job_match_refresh_queue enable row level security;
revoke all on public.job_match_refresh_queue from anon, authenticated;
grant select, insert, update, delete on public.job_match_refresh_queue to service_role;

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
    or (old.status is distinct from new.status)
    or (old.is_archived is distinct from new.is_archived)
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

drop trigger if exists enqueue_job_match_refresh on public.job_postings;
create trigger enqueue_job_match_refresh after update of
  title, description, requirements, required_skills, preferred_skills,
  job_embedding, status, is_archived on public.job_postings
  for each row execute function public.enqueue_job_match_refresh();

create or replace function public.claim_job_match_refresh(p_limit integer default 2)
returns table (job_id uuid, generation bigint, lease_token uuid)
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  with due as (
    select q.job_id from public.job_match_refresh_queue q
    where q.next_attempt_at <= now()
      and (q.lease_until is null or q.lease_until < now())
    order by q.next_attempt_at, q.created_at
    for update skip locked
    limit least(greatest(coalesce(p_limit, 1), 1), 5)
  )
  update public.job_match_refresh_queue q set
    lease_token = gen_random_uuid(),
    lease_until = now() + interval '2 minutes',
    attempts = q.attempts + 1,
    updated_at = now()
  from due where q.job_id = due.job_id
  returning q.job_id, q.generation, q.lease_token;
end;
$$;

create or replace function public.renew_job_match_refresh(
  p_job_id uuid, p_token uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.job_match_refresh_queue set
    lease_until = now() + interval '2 minutes', updated_at = now()
  where job_id = p_job_id and lease_token = p_token and lease_until > now();
  return found;
end;
$$;

create or replace function public.finish_job_match_refresh(
  p_job_id uuid, p_generation bigint, p_token uuid, p_succeeded boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare current_generation bigint;
begin
  select q.generation into current_generation
  from public.job_match_refresh_queue q
  where q.job_id = p_job_id and q.lease_token = p_token
    and q.lease_until > now() for update;
  if not found then return false; end if;

  if current_generation <> p_generation then
    update public.job_match_refresh_queue set
      lease_token = null, lease_until = null,
      next_attempt_at = now(), updated_at = now()
    where job_id = p_job_id;
  elsif p_succeeded then
    delete from public.job_match_refresh_queue where job_id = p_job_id;
  else
    update public.job_match_refresh_queue set
      lease_token = null, lease_until = null,
      next_attempt_at = now() + make_interval(secs => power(2, least(attempts, 8))::integer),
      updated_at = now()
    where job_id = p_job_id;
  end if;
  return true;
end;
$$;

revoke all on function public.claim_job_match_refresh(integer) from public, anon, authenticated;
revoke all on function public.renew_job_match_refresh(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_job_match_refresh(uuid, bigint, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_job_match_refresh(integer) to service_role;
grant execute on function public.renew_job_match_refresh(uuid, uuid) to service_role;
grant execute on function public.finish_job_match_refresh(uuid, bigint, uuid, boolean) to service_role;

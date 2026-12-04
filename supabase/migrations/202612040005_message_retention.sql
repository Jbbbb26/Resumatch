-- Terminal application threads are retained for 90 days after closure.
-- Active applications and their messages are never selected by this cleanup.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
-- Give existing closed conversations a full 90-day notice period from rollout.
create table if not exists public.message_retention_policy (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default now()
);
insert into public.message_retention_policy(singleton) values(true) on conflict do nothing;
revoke all on public.message_retention_policy from anon, authenticated;
create or replace function public.prune_closed_application_messages()
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer; rollout_at timestamptz;
begin
  select activated_at into rollout_at from public.message_retention_policy where singleton = true;
  delete from public.messages m using public.applications a
  where a.id = m.application_id
    and a.status in ('Rejected','Withdrawn','Hired')
    and greatest(coalesce(a.status_updated_at,a.applied_at), rollout_at) < now() - interval '90 days';
  get diagnostics removed = row_count;
  return removed;
end; $$;
revoke all on function public.prune_closed_application_messages() from public, anon, authenticated;
do $$ begin
  if exists(select 1 from cron.job where jobname = 'resumatch-message-retention') then
    perform cron.unschedule('resumatch-message-retention');
  end if;
  perform cron.schedule('resumatch-message-retention','15 3 * * *',
    'select public.prune_closed_application_messages()');
end $$;

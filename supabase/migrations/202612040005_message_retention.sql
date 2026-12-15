-- Terminal application threads are retained for 90 days after closure.
-- Active applications and their messages are never selected by this cleanup.
create extension if not exists pg_cron with schema pg_catalog;
create or replace function public.prune_closed_application_messages()
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  delete from public.messages m using public.applications a
  where a.id = m.application_id
    and a.status in ('Rejected','Withdrawn','Hired')
    and coalesce(a.status_updated_at,a.applied_at) < now() - interval '90 days';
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

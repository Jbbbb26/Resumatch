-- Dispatch candidate pipeline notifications to the EmailJS Edge Function.
-- Store `notification_email_url` and `notification_webhook_secret` in Supabase
-- Vault before applying this migration. The Edge Function must have the same
-- value under NOTIFICATION_WEBHOOK_SECRET.
create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

create or replace function public.email_candidate_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  function_url text;
  webhook_secret text;
begin
  select decrypted_secret into function_url
  from vault.decrypted_secrets where name = 'notification_email_url';
  select decrypted_secret into webhook_secret
  from vault.decrypted_secrets where name = 'notification_webhook_secret';

  if function_url is null or webhook_secret is null then
    raise warning 'Candidate notification email webhook is missing Vault configuration.';
    return new;
  end if;

  perform net.http_post(
    url := function_url,
    body := jsonb_build_object(
      'type', 'INSERT', 'table', 'notifications', 'schema', 'public',
      'record', to_jsonb(new), 'old_record', null
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', webhook_secret),
    timeout_milliseconds := 5000
  );
  return new;
end;
$$;

drop trigger if exists notifications_email_candidate on public.notifications;
create trigger notifications_email_candidate
after insert on public.notifications
for each row when (new.type in ('status_changed', 'interview_updated'))
execute function public.email_candidate_notification();

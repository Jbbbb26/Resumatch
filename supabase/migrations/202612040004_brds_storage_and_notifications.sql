-- Match the 10 MiB PDF limit enforced by the candidate UI and parser.
update storage.buckets set file_size_limit = 10485760 where id = 'resumes';

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  application_emails boolean not null default true,
  message_emails boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
grant select, insert, update on public.notification_preferences to authenticated;
create policy "Users read own notification preferences" on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users create own notification preferences" on public.notification_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users update own notification preferences" on public.notification_preferences
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- A generic notification avoids copying private message text into email/logs.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('new_applicant','reapplied','status_changed','interview_updated','withdrawn','new_message'));
create or replace function public.notify_new_application_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_job_id uuid;
begin
  select a.job_id into v_job_id from public.applications a where a.id = new.application_id;
  if v_job_id is null or new.recipient_id is null then return new; end if;
  insert into public.notifications(user_id,type,title,body,job_id,application_id)
  values(new.recipient_id,'new_message','New message','You have a new message about an application.',v_job_id,new.application_id);
  return new;
end; $$;
drop trigger if exists messages_notify_recipient on public.messages;
create trigger messages_notify_recipient after insert on public.messages
for each row execute function public.notify_new_application_message();

-- Existing webhook handler sends application and message notifications. The
-- Edge Function checks the recipient's preference before contacting EmailJS.
drop trigger if exists notifications_email_candidate on public.notifications;
create trigger notifications_email_candidate after insert on public.notifications
for each row when (new.type in ('status_changed','interview_updated','new_message'))
execute function public.email_candidate_notification();

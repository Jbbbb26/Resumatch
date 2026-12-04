-- Login rate limits are managed by the Express backend's service-role client.
-- Public callers must not be able to reset their own lockout state.
revoke all on function public.clear_login_failures(text) from public, anon, authenticated;
revoke all on function public.record_login_failure(text,integer,integer) from public, anon, authenticated;
revoke all on function public.login_lock_remaining(text[]) from public, anon, authenticated;
grant execute on function public.clear_login_failures(text) to service_role;
grant execute on function public.record_login_failure(text,integer,integer) to service_role;
grant execute on function public.login_lock_remaining(text[]) to service_role;

-- These RPCs require a signed-in participant. Their bodies retain the
-- application/role checks, and EXECUTE grants now match that boundary.
revoke all on function public.apply_to_job(uuid,numeric,jsonb) from public, anon;
revoke all on function public.reapply_to_job(uuid,numeric) from public, anon;
revoke all on function public.withdraw_application(uuid) from public, anon;
revoke all on function public.list_conversations(uuid) from public, anon;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
revoke all on function public.unread_message_count() from public, anon;
revoke all on function public.can_read_job_attachments(uuid) from public, anon;
grant execute on function public.apply_to_job(uuid,numeric,jsonb) to authenticated;
grant execute on function public.reapply_to_job(uuid,numeric) to authenticated;
grant execute on function public.withdraw_application(uuid) to authenticated;
grant execute on function public.list_conversations(uuid) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
grant execute on function public.unread_message_count() to authenticated;
grant execute on function public.can_read_job_attachments(uuid) to authenticated;

-- Trigger-only functions never need direct API execution.
do $$ declare fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
      and p.prosecdef
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;
end $$;

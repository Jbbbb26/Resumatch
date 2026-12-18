-- Undo 20261219130000_readable_storage_folders.sql (staging only).
-- Run scripts/move-storage-to-readable-folders.js --undo <plan file> first, so
-- every file is back in its id-only folder; then run this to restore the rules.

begin;

do $$
declare
  pol record;
  wrapped constant text := 'public\.storage_folder_owner\(\(storage\.foldername\(((objects\.)?name)\)\)\[(\d+)\]\)';
  plain constant text := '(storage.foldername(\1))[\3]';
begin
  for pol in
    select policyname, qual, with_check from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and coalesce(qual, '') || coalesce(with_check, '') like '%storage_folder_owner%'
  loop
    execute format('alter policy %I on storage.objects', pol.policyname)
      || case when pol.qual is null then '' else format(' using (%s)', regexp_replace(pol.qual, wrapped, plain, 'g')) end
      || case when pol.with_check is null then '' else format(' with check (%s)', regexp_replace(pol.with_check, wrapped, plain, 'g')) end;
  end loop;
end $$;

do $$
declare
  def text := pg_get_functiondef('public.can_read_resume_version(text)'::regprocedure);
begin
  execute replace(def, 'public.storage_folder_owner(split_part(p_path, ''/'', 2)) = auth.uid()::text',
    'split_part(p_path, ''/'', 2) = auth.uid()::text');
end $$;

do $$
declare
  def text := pg_get_functiondef('public.submit_reviewed_application(uuid, uuid, numeric, jsonb)'::regprocedure);
begin
  execute replace(def, 'and split_part(name, ''/'', 1) = ''versions''
         and public.storage_folder_owner(split_part(name, ''/'', 2)) = v_candidate_id::text
         and split_part(name, ''/'', 3) <> '''' and split_part(name, ''/'', 4) = ''''',
    'and name like ''versions/'' || v_candidate_id::text || ''/%''');
end $$;

alter table public.candidate_profiles drop constraint if exists candidate_profiles_avatar_path_own_folder;
alter table public.candidate_profiles add constraint candidate_profiles_avatar_path_own_folder
  check (avatar_path is null or starts_with(avatar_path, id::text || '/'));

drop function if exists public.storage_folder_owner(text);

commit;

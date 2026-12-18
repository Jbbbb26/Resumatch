-- Readable storage folders.
--
-- Files were stored under folders named only by id, for example
--   resumes/versions/3f2a…7d4e/…  or  company-media/3f2a…7d4e/logo-…png
-- which made a person's or company's files hard to find in the dashboard.
-- New uploads use "<Name>_<id>" folders instead, for example
--   resumes/versions/Juan-Dela-Cruz_3f2a…7d4e/Juan-Dela-Cruz_Resume_2026-12-19.pdf
--   job-attachments/Acme-Corp_<recruiter id>/Web-Developer_<job id>/Job-Brief_ab12cd34.pdf
--
-- Access rules still decide by id only: storage_folder_owner() returns the id at
-- the end of a folder name (or the whole name for an older bare-id folder), and
-- every rule that compared a folder with an id now compares that id. A name in a
-- folder grants nothing: an upload is accepted only when the id it ends with is
-- the uploader's own.
--
-- Safe to run more than once. Undo (staging only):
-- supabase/rollbacks/20261219130000_readable_storage_folders_undo.sql

begin;

create or replace function public.storage_folder_owner(p_segment text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(coalesce(
    substring(p_segment from '_([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})$'),
    p_segment));
$$;

comment on function public.storage_folder_owner(text) is
  'Owner id of a storage folder named "<Name>_<id>" or "<id>". Used by storage access rules.';

-- Every storage rule that reads an id from a folder name reads it through
-- storage_folder_owner() instead. Rules already converted are left alone.
do $$
declare
  pol record;
  folder_ref constant text := '\(storage\.foldername\(((objects\.)?name)\)\)\[(\d+)\]';
  wrapped constant text := 'public.storage_folder_owner((storage.foldername(\1))[\3])';
  new_using text;
  new_check text;
begin
  for pol in
    select policyname, qual, with_check from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ~ folder_ref or coalesce(with_check, '') ~ folder_ref)
      and coalesce(qual, '') || coalesce(with_check, '') not like '%storage_folder_owner%'
  loop
    new_using := regexp_replace(pol.qual, folder_ref, wrapped, 'g');
    new_check := regexp_replace(pol.with_check, folder_ref, wrapped, 'g');
    execute format('alter policy %I on storage.objects', pol.policyname)
      || case when new_using is null then '' else format(' using (%s)', new_using) end
      || case when new_check is null then '' else format(' with check (%s)', new_check) end;
  end loop;
end $$;

-- A profile photo must sit in its owner's folder: <Name>_<id>/ or <id>/.
alter table public.candidate_profiles drop constraint if exists candidate_profiles_avatar_path_own_folder;
alter table public.candidate_profiles add constraint candidate_profiles_avatar_path_own_folder check (
  avatar_path is null
  or (public.storage_folder_owner(split_part(avatar_path, '/', 1)) = id::text and split_part(avatar_path, '/', 2) <> '')
);

-- Resume versions: the owner is the id at the end of versions/<folder>/.
do $$
declare
  def text := pg_get_functiondef('public.can_read_resume_version(text)'::regprocedure);
  old_check constant text := 'split_part(p_path, ''/'', 2) = auth.uid()::text';
begin
  if position(old_check in def) > 0 then
    execute replace(def, old_check,
      'public.storage_folder_owner(split_part(p_path, ''/'', 2)) = auth.uid()::text');
  end if;
end $$;

do $$
declare
  def text := pg_get_functiondef('public.submit_reviewed_application(uuid, uuid, numeric, jsonb)'::regprocedure);
  old_check constant text := 'and name like ''versions/'' || v_candidate_id::text || ''/%''';
begin
  if position(old_check in def) > 0 then
    execute replace(def, old_check,
      'and split_part(name, ''/'', 1) = ''versions''
         and public.storage_folder_owner(split_part(name, ''/'', 2)) = v_candidate_id::text
         and split_part(name, ''/'', 3) <> '''' and split_part(name, ''/'', 4) = ''''');
  end if;
end $$;

commit;

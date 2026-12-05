-- Only the fields displayed on job cards and public company summaries.
-- Keep private employer contact details behind the owner's row policy.
create or replace function public.get_public_employers(p_company_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'companyName', e."companyName",
    'website', e.website,
    'industry', e.industry,
    'size', e.size,
    'location', e.location,
    'description', e.description,
    'logo_url', e.logo_url
  )), '[]'::jsonb)
  from public.employers e
  where e.id = any(p_company_ids)
    and cardinality(p_company_ids) <= 100;
$$;

revoke all on function public.get_public_employers(uuid[]) from public;
grant execute on function public.get_public_employers(uuid[]) to anon, authenticated;

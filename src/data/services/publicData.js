import { supabase } from '../../../supabaseClient.js';

// Data for pages that signed-out visitors can open from a shared link.
// Both come from security-definer functions that return display fields only
// (see the public job/company migration).

const isMissingFunction = (error) => error?.code === 'PGRST202' || /could not find the function/i.test(error?.message || '');

/** Public display fields for up to 100 companies, with no private contact data. */
export async function fetchPublicEmployers(companyIds) {
  if (!companyIds?.length) return [];
  const ids = [...new Set(companyIds)];
  const batches = [];
  for (let index = 0; index < ids.length; index += 100) batches.push(ids.slice(index, index + 100));
  const results = await Promise.all(batches.map(async (batch) => {
    const { data, error } = await supabase.rpc('get_public_employers', { p_company_ids: batch });
    if (!error) return Array.isArray(data) ? data : [];
    if (!isMissingFunction(error)) throw error;
    // Safe during deployment before the new RPC is available; select only display fields.
    const fallback = await supabase.from('employers')
      .select('id,companyName,website,industry,size,location,description,logo_url')
      .in('id', batch);
    if (fallback.error) throw fallback.error;
    return fallback.data || [];
  }));
  return results.flat();
}

/** One active job with company_name and company_logo_url, or null if it is gone. */
export async function fetchPublicJob(jobId) {
  const { data, error } = await supabase.rpc('get_public_job', { p_job_id: jobId });
  if (error) {
    if (isMissingFunction(error)) throw new Error('Public job pages are not set up yet. Run the public job and company migration in Supabase.');
    throw error;
  }
  return data || null;
}

/** { company, jobs } for a company page, or null if the company does not exist. */
export async function fetchPublicCompany(companyId) {
  const { data, error } = await supabase.rpc('get_public_company', { p_company_id: companyId });
  if (!error) return data?.company ? { company: data.company, jobs: data.jobs || [] } : null;
  if (isMissingFunction(error)) throw new Error('Public company pages are not set up yet. Run the public job and company migration in Supabase.');
  throw error;
}

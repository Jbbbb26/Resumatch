import { buildShareMetadata, injectShareMetadata } from '../src/data/publicMetadata.js';

export default async function handler(request, response) {
  const publicHost = request.headers.host;
  if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(String(publicHost || ''))) {
    response.status(400).send('Invalid host'); return;
  }
  // Load the app page from the address the guest opened. VERCEL_URL is the
  // deployment's own address, which Vercel Deployment Protection hides behind
  // a Vercel login, so guests were sent that login page instead of the job.
  const origin = `https://${publicHost}`;
  const kind = request.query.kind;
  const id = request.query.id;
  if (!['job', 'company'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
    response.status(404).send('Page not found'); return;
  }
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) { response.status(503).send('Public pages are unavailable'); return; }
  const route = kind === 'job' ? 'jobs' : 'companies';
  const canonicalUrl = `${origin}/${route}/${encodeURIComponent(id)}`;
  try {
    const [template, rpc] = await Promise.all([
      fetch(`${origin}/index.html`),
      fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_public_${kind}`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'job' ? { p_job_id: id } : { p_company_id: id }),
      }),
    ]);
    if (!template.ok || !rpc.ok) throw new Error('Could not load public page data');
    const page = await template.text();
    // Never pass on someone else's page (for example a hosting login screen) as ours.
    if (!page.includes('id="root"')) throw new Error('The app page could not be loaded.');
    const data = await rpc.json();
    if (!data || (kind === 'company' && !data.company)) { response.status(404).send('Page not found'); return; }
    const metadata = buildShareMetadata(kind, data, canonicalUrl);
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    response.status(200).send(injectShareMetadata(page, metadata));
  } catch (error) {
    console.error('Public metadata error:', error);
    response.status(503).send('Public page is temporarily unavailable');
  }
}

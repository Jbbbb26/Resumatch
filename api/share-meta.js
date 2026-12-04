import { buildShareMetadata, injectShareMetadata } from '../src/data/publicMetadata.js';

export default async function handler(request, response) {
  const publicHost = request.headers.host;
  const assetHost = process.env.VERCEL_URL || publicHost;
  if (![publicHost, assetHost].every((host) => /^[a-z0-9.-]+(?::\d+)?$/i.test(String(host || '')))) {
    response.status(400).send('Invalid host'); return;
  }
  const origin = `https://${publicHost}`;
  const assetOrigin = `https://${assetHost}`;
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
      fetch(`${assetOrigin}/index.html`),
      fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_public_${kind}`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'job' ? { p_job_id: id } : { p_company_id: id }),
      }),
    ]);
    if (!template.ok || !rpc.ok) throw new Error('Could not load public page data');
    const data = await rpc.json();
    if (!data || (kind === 'company' && !data.company)) { response.status(404).send('Page not found'); return; }
    const metadata = buildShareMetadata(kind, data, canonicalUrl);
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    response.status(200).send(injectShareMetadata(await template.text(), metadata));
  } catch (error) {
    console.error('Public metadata error:', error);
    response.status(503).send('Public page is temporarily unavailable');
  }
}

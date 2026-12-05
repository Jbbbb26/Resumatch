import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../api/share-meta.js';

test('shared job route returns HTML with metadata from the public RPC', async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.VITE_SUPABASE_URL;
  const previousKey = process.env.VITE_SUPABASE_ANON_KEY;
  const previousVercelUrl = process.env.VERCEL_URL;
  const requests = [];
  try {
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'public-key';
    process.env.VERCEL_URL = 'deployment.vercel.app';
    globalThis.fetch = async (url, options) => {
      requests.push({ url, options });
      return url.endsWith('/index.html')
        ? { ok: true, text: async () => '<html><head><title>ResuMatch</title></head><body><div id="root"></div></body></html>' }
        : { ok: true, json: async () => ({ title: 'Support Specialist', company_name: 'Example Co', description: 'Support customers.' }) };
    };
    const response = { statusCode: 0, headers: {}, setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.statusCode = code; return this; }, send(body) { this.body = body; } };
    await handler({ headers: { host: 'resumatch.example' }, query: { kind: 'job', id: '12345678-1234-1234-1234-123456789abc' } }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /"@type":"JobPosting"/);
    assert.match(response.body, /https:\/\/resumatch\.example\/jobs\/12345678/);
    assert.equal(requests[0].url, 'https://deployment.vercel.app/index.html');
    assert.match(requests[1].url, /get_public_job$/);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries({ VITE_SUPABASE_URL: previousUrl, VITE_SUPABASE_ANON_KEY: previousKey, VERCEL_URL: previousVercelUrl })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

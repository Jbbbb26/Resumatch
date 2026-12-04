import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShareMetadata, injectShareMetadata } from '../src/data/publicMetadata.js';

test('public job metadata includes safe preview and JobPosting schema', () => {
  const metadata = buildShareMetadata('job', {
    title: 'Support <script> Specialist', company_name: 'Example & Co',
    description: '<p>Help customers.</p>', created_at: '2026-12-04T00:00:00Z',
    employment_type: 'Full-time', location: 'Manila', salary_min: 30000, salary_max: 40000,
    company_logo_url: 'https://example.com/logo.png',
  }, 'https://resumatch.example/jobs/123');
  const page = injectShareMetadata('<html><head><title>ResuMatch</title></head><body></body></html>', metadata);
  assert.match(page, /property="og:title"/);
  assert.match(page, /"@type":"JobPosting"/);
  assert.match(page, /"baseSalary"/);
  assert.ok(!page.includes('<script> Specialist'));
  assert.ok(!page.includes('<title>ResuMatch</title>'));
});

test('public company metadata includes Organization schema and ignores unsafe logo URLs', () => {
  const metadata = buildShareMetadata('company', { company: {
    companyName: 'Example Co', description: 'Hiring in Manila', logo_url: 'javascript:alert(1)',
  } }, 'https://resumatch.example/companies/123');
  assert.match(metadata.tags, /"@type":"Organization"/);
  assert.ok(!metadata.tags.includes('og:image'));
});

import { stripHiddenBlocks } from './services/richText.js';

const plain = (value, limit = 220) => stripHiddenBlocks(value)
  .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, limit);
const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const absoluteHttpUrl = (value) => {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
};
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

export function buildShareMetadata(kind, data, canonicalUrl) {
  if (!data) return null;
  const company = kind === 'company' ? data.company : data;
  const title = kind === 'company'
    ? `${plain(company?.companyName, 90)} | ResuMatch`
    : `${plain(data.title, 90)} at ${plain(data.company_name || 'a company', 90)} | ResuMatch`;
  const description = kind === 'company'
    ? plain(company?.description || `Explore jobs at ${company?.companyName || 'this company'} on ResuMatch.`)
    : plain(data.description || data.requirements || `Explore ${data.title} on ResuMatch.`);
  const image = absoluteHttpUrl(kind === 'company' ? company?.logo_url : data.company_logo_url);
  const schema = kind === 'company' ? {
    '@context': 'https://schema.org', '@type': 'Organization',
    name: plain(company?.companyName, 120), url: canonicalUrl,
    ...(image ? { logo: image } : {}),
    ...(company?.website && absoluteHttpUrl(company.website) ? { sameAs: absoluteHttpUrl(company.website) } : {}),
    description,
  } : {
    '@context': 'https://schema.org', '@type': 'JobPosting',
    title: plain(data.title, 180), description: plain(data.description || data.requirements, 5000),
    datePosted: data.created_at ? new Date(data.created_at).toISOString().slice(0, 10) : undefined,
    employmentType: data.employment_type ? plain(data.employment_type).replace(/[-\s]+/g, '_').toUpperCase() : undefined,
    hiringOrganization: { '@type': 'Organization', name: plain(data.company_name || 'Company', 120), ...(image ? { logo: image } : {}) },
    jobLocation: data.location ? { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: plain(data.location, 160), addressCountry: 'PH' } } : undefined,
    ...(data.work_type === 'Remote' ? { jobLocationType: 'TELECOMMUTE' } : {}),
    ...(Number.isFinite(Number(data.salary_min)) && Number.isFinite(Number(data.salary_max)) && data.salary_min != null && data.salary_max != null
      ? { baseSalary: { '@type': 'MonetaryAmount', currency: 'PHP', value: { '@type': 'QuantitativeValue', minValue: Number(data.salary_min), maxValue: Number(data.salary_max), unitText: 'MONTH' } } } : {}),
    url: canonicalUrl,
  };
  const tags = [
    `<title>${html(title)}</title>`,
    `<meta name="description" content="${html(description)}">`,
    `<link rel="canonical" href="${html(canonicalUrl)}">`,
    `<meta property="og:type" content="${kind === 'company' ? 'website' : 'article'}">`,
    `<meta property="og:title" content="${html(title)}">`,
    `<meta property="og:description" content="${html(description)}">`,
    `<meta property="og:url" content="${html(canonicalUrl)}">`,
    ...(image ? [`<meta property="og:image" content="${html(image)}">`] : []),
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<script type="application/ld+json">${scriptJson(schema)}</script>`,
  ].join('\n    ');
  return { title, description, tags };
}

export function injectShareMetadata(document, metadata) {
  if (!metadata) return document;
  return document.replace(/<title>[^<]*<\/title>/i, '').replace('</head>', `    ${metadata.tags}\n  </head>`);
}

// Checks that an email address is not disposable, is a work email for a new recruiter,
// and that its domain can receive mail.
import { Resolver } from 'node:dns/promises';
import { validateEmail } from './src/data/validation.js';
import { accountEmailDomainProblem, emailDomain } from './supabase/functions/_shared/emailDomains.js';

const NO_SUCH_DOMAIN = new Set(['ENOTFOUND', 'ENODATA', 'EBADNAME']);
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 500;

/**
 * Returns check(email, role?) → '' when the address is acceptable, or an error message.
 * Pass role 'recruiter' at sign-up to also refuse free email services (FR-AUTH-02).
 * DNS outages never block a user: the emailed code still proves the address works.
 */
export function createEmailDomainCheck({ resolver = new Resolver({ timeout: 2000, tries: 2 }), now = Date.now } = {}) {
  const cache = new Map(); // domain → { receivesMail, expires }

  const lookup = async (query) => {
    try { return { records: await query() }; }
    catch (error) { return NO_SUCH_DOMAIN.has(error?.code) ? { records: [] } : { unknown: true }; }
  };

  // true, false, or null when DNS could not answer.
  const receivesMail = async (domain) => {
    const mx = await lookup(() => resolver.resolveMx(domain));
    if (mx.unknown) return null;
    // A single MX record with an empty host (RFC 7505) means "no mail here".
    if (mx.records.length) return mx.records.some((record) => record.exchange && record.exchange !== '.');
    // Without MX records, mail is delivered to the domain's own address.
    const [v4, v6] = await Promise.all([lookup(() => resolver.resolve4(domain)), lookup(() => resolver.resolve6(domain))]);
    if (v4.records?.length || v6.records?.length) return true;
    return v4.unknown || v6.unknown ? null : false;
  };

  return async function checkEmailDomain(email, role) {
    const formatError = validateEmail(email);
    if (formatError) return formatError;
    const domain = emailDomain(email);
    const domainProblem = accountEmailDomainProblem(email, role, { supabaseUrl: process.env.SUPABASE_URL });
    if (domainProblem) return domainProblem;

    let entry = cache.get(domain);
    if (!entry || entry.expires <= now()) {
      const result = await receivesMail(domain);
      if (result === null) return '';
      entry = { receivesMail: result, expires: now() + CACHE_MS };
      cache.delete(domain);
      cache.set(domain, entry);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    }
    return entry.receivesMail ? '' : `"${domain}" cannot receive email. Check the spelling of your address.`;
  };
}

// Temporary-inbox providers that may not be used for an account. Shared by the
// browser forms, the API server and the Auth email hook, so it uses no platform APIs.
// New providers appear often: add them here.
export const DISPOSABLE_DOMAINS = new Set(`
0-mail.com 10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonbox.net burnermail.io
byom.de cock.li deadaddress.com discard.email discardmail.com discardmail.de dispostable.com
dropmail.me email-fake.com emailfake.com emailondeck.com emailtemporanea.com emltmp.com
fake-mail.net fakeinbox.com fakemail.net fakemailgenerator.com filzmail.com generator.email
getairmail.com getnada.com grr.la guerrillamail.biz guerrillamail.com guerrillamail.de
guerrillamail.info guerrillamail.net guerrillamail.org guerrillamailblock.com harakirimail.com
inboxbear.com inboxkitten.com incognitomail.com incognitomail.org jetable.org kasmail.com
mail-temp.com mail-temporaire.fr mail.tm mailcatch.com maildrop.cc mailexpire.com mailinator.com
mailinator.net mailinator2.com mailmoat.com mailnesia.com mailnull.com mailpoof.com mailsac.com
mailtemp.info meltmail.com minuteinbox.com mintemail.com moakt.cc moakt.com mohmal.com
mt2015.com mytemp.email mytrashmail.com nada.email nowmymail.com one-time.email sharklasers.com
smailpro.com spam4.me spambox.us spamex.com spamgourmet.com temp-mail.com temp-mail.io
temp-mail.org tempail.com tempinbox.com tempmail.com tempmail.dev tempmail.net tempmail.plus
tempmailaddress.com tempmailo.com tempr.email throwawaymail.com trash-mail.com trashmail.com
trashmail.de trashmail.me trashmail.net trbvm.com wegwerfmail.de wegwerfmail.net yopmail.com
yopmail.fr yopmail.net
`.trim().split(/\s+/));

export const DISPOSABLE_EMAIL_MESSAGE = 'Temporary email addresses are not allowed. Use your personal or work email.';

export const emailDomain = (email) => String(email ?? '').trim().toLowerCase().split('@').pop().replace(/\.$/, '');

// Free personal email services. Recruiter accounts must use a work email on their
// company's own domain (BR/FR-AUTH-02), so these are refused for recruiters only.
export const FREE_EMAIL_DOMAINS = new Set(`
gmail.com googlemail.com yahoo.com yahoo.com.ph yahoo.co.uk yahoo.co.jp ymail.com rocketmail.com
outlook.com outlook.ph hotmail.com hotmail.co.uk live.com live.com.ph msn.com icloud.com me.com mac.com
aol.com proton.me protonmail.com pm.me gmx.com gmx.net mail.com zoho.com zohomail.com yandex.com
yandex.ru tutanota.com tuta.io fastmail.com hey.com inbox.com rediffmail.com qq.com 163.com 126.com
naver.com
`.trim().split(/\s+/));

export const WORK_EMAIL_MESSAGE = 'Recruiter accounts need a work email on your company\'s domain (for example, name@yourcompany.com). Free email services such as Gmail, Yahoo and Outlook are not accepted.';

export const isFreeEmailDomain = (domain) => FREE_EMAIL_DOMAINS.has(String(domain ?? '').toLowerCase().replace(/\.$/, ''));

// Projects where recruiters may use Gmail and other free email services. Empty: every
// project, staging included, requires a work email (FR-AUTH-02). Ended 2026-12-19.
// School and company domains such as iskolarngbayan.pup.edu.ph count as work email.
// To allow free email on a project again for testing, add its project ref here.
export const FREE_RECRUITER_EMAIL_PROJECTS = new Set([]);

/** True when supabaseUrl belongs to a project that temporarily accepts free recruiter emails. */
export function allowsFreeRecruiterEmail(supabaseUrl) {
  const host = String(supabaseUrl ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/:]/)[0];
  return host.endsWith('.supabase.co') && FREE_RECRUITER_EMAIL_PROJECTS.has(host.split('.')[0]);
}

/**
 * '' when the address may be used for this account type, or the reason it may not.
 * Pass the Supabase project URL the caller is connected to (see allowsFreeRecruiterEmail).
 */
export function accountEmailDomainProblem(email, role, { supabaseUrl } = {}) {
  const domain = emailDomain(email);
  if (isDisposableDomain(domain)) return DISPOSABLE_EMAIL_MESSAGE;
  if (role === 'recruiter' && isFreeEmailDomain(domain) && !allowsFreeRecruiterEmail(supabaseUrl)) return WORK_EMAIL_MESSAGE;
  return '';
}

/** True for a listed domain or any subdomain of one. */
export function isDisposableDomain(domain) {
  const labels = String(domain ?? '').toLowerCase().split('.');
  return labels.some((_, index) => DISPOSABLE_DOMAINS.has(labels.slice(index).join('.')));
}

// Builds the email for one in-app notification. Plain JS (no Deno APIs) so it
// can be tested with Node as well.

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const isUrl = (value) => /^https?:\/\/\S+$/i.test(String(value || '').trim());

const STATUS_EMAIL_CONTENT = {
  applied: { subject: 'Application received | ResuMatch', message: 'Your application has been received. You can follow its progress in ResuMatch.' },
  screening: { subject: 'Your application is in screening | ResuMatch', message: 'Your application has moved to screening. The recruiter is reviewing your information.' },
  interview: { subject: 'Your application is in the interview stage | ResuMatch', message: 'Your application has moved to the interview stage. Open ResuMatch to review the latest details.' },
  offer: { subject: 'Your application is in the offer stage | ResuMatch', message: 'Your application has moved to the offer stage. Open ResuMatch to review the update.' },
  hired: { subject: 'Your application status is Hired | ResuMatch', message: 'Your application status is now Hired. Open ResuMatch to review the update.' },
  rejected: { subject: 'Update on your application | ResuMatch', message: 'Thank you for applying. The recruiter has decided not to move forward with your application. You can review any feedback in ResuMatch.' },
  withdrawn: { subject: 'Your application was withdrawn | ResuMatch', message: 'Your application has been withdrawn. You can review its details in ResuMatch.' },
};

function formatWhen(iso, timeZone) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short',
  }).format(date);
}

/**
 * @param {object} input
 * @param {object} input.notification   row from public.notifications
 * @param {object} [input.application]  row from public.applications (optional)
 * @param {string} [input.companyName]
 * @param {string} [input.jobTitle]
 * @param {string} [input.applicantName]  shown to recruiters
 * @param {string} [input.recipientName]
 * @param {string} input.appUrl         e.g. https://resumatch.vercel.app
 * @param {string} [input.timeZone]     IANA zone for interview times, e.g. Asia/Manila
 * @returns {{ subject, heading, message, detailsHtml, detailsText, actionUrl, actionLabel }}
 */
export function buildNotificationEmail({ notification, application, companyName, jobTitle, applicantName, recipientName, appUrl, timeZone = 'Asia/Manila' }) {
  const base = String(appUrl || '').replace(/\/$/, '');
  const isRecruiterNotice = ['new_applicant', 'reapplied', 'withdrawn'].includes(notification.type);
  const actionUrl = notification.type === 'new_message' && notification.application_id
    ? `${base}/messages?application=${encodeURIComponent(notification.application_id)}`
    : isRecruiterNotice
    ? `${base}/recruiter-dashboard`
    : notification.application_id
      ? `${base}/candidate-dashboard?application=${encodeURIComponent(notification.application_id)}`
      : `${base}/candidate-dashboard`;

  const details = []; // [label, value, isLink]
  if (isRecruiterNotice && applicantName) details.push(['Applicant', applicantName]);
  if (jobTitle) details.push(['Position', jobTitle]);
  if (companyName && !isRecruiterNotice) details.push(['Company', companyName]);

  const status = application?.status;
  if (isRecruiterNotice) details.push(['Event', { new_applicant: 'New application', reapplied: 'Applied again', withdrawn: 'Application withdrawn' }[notification.type]]);
  if (notification.type === 'status_changed' && status) details.push(['Application status', status]);
  if (application && (notification.type === 'interview_updated' || notification.type === 'status_changed' && status === 'Interview') && application.interview_at) {
    details.push(['When', formatWhen(application.interview_at, timeZone)]);
    if (application.interview_mode) details.push(['Format', application.interview_mode]);
    if (application.interview_location) {
      details.push([application.interview_mode === 'Video call' ? 'Link' : 'Where', application.interview_location, isUrl(application.interview_location)]);
    }
    if (application.interview_notes) details.push(['Message from the recruiter', application.interview_notes]);
  }
  if (application && status === 'Rejected' && notification.type === 'status_changed' && application.candidate_feedback) {
    details.push(['Feedback from the recruiter', application.candidate_feedback]);
  }

  const detailsHtml = details.map(([label, value, link]) => {
    const safe = escapeHtml(value).replace(/\n/g, '<br>');
    const shown = link ? `<a href="${escapeHtml(String(value).trim())}">${safe}</a>` : safe;
    return `<p style="margin:0 0 10px"><strong>${escapeHtml(label)}:</strong><br>${shown}</p>`;
  }).join('');
  const detailsText = details.map(([label, value]) => `${label}: ${value}`).join('\n');
  const statusKey = String(status || '').toLowerCase();
  const statusContent = notification.type === 'status_changed'
    ? STATUS_EMAIL_CONTENT[statusKey === 'withdraw' ? 'withdrawn' : statusKey]
    : null;
  const interviewContent = notification.type === 'interview_updated'
    ? { subject: 'Your interview details were updated | ResuMatch', message: 'Your interview details have been updated. Open ResuMatch to review the latest schedule and instructions.' }
    : null;
  const messageContent = notification.type === 'new_message'
    ? { subject: 'New message about your application | ResuMatch', message: 'You have a new message in ResuMatch. Open the conversation to read and reply.' }
    : null;
  const withdrawnContent = notification.type === 'withdrawn'
    ? { subject: 'A candidate withdrew their application | ResuMatch', message: notification.body || 'A candidate withdrew their application. They have been removed from your active pipeline.' }
    : null;
  const applicant = applicantName || 'A candidate';
  const position = jobTitle || 'your job listing';
  const applicantContent = {
    new_applicant: { subject: `New application for ${position} | ResuMatch`, message: `${applicant} applied for ${position}. Open your pipeline to review their application.` },
    reapplied: { subject: `New application for ${position} | ResuMatch`, message: `${applicant} applied again for ${position}. Open your pipeline to review their updated application.` },
  }[notification.type];
  const emailContent = statusContent || interviewContent || messageContent || withdrawnContent || applicantContent;

  return {
    subject: emailContent?.subject || notification.title || 'ResuMatch update',
    heading: recipientName ? `Hi ${recipientName},` : 'Hi,',
    message: emailContent?.message || notification.body || notification.title || 'There is an update on ResuMatch.',
    detailsHtml,
    detailsText,
    actionUrl,
    actionLabel: notification.type === 'new_message' ? 'Open conversation' : isRecruiterNotice ? 'Open your pipeline' : 'View application',
  };
}

export const CANDIDATE_EMAIL_TYPES = ['status_changed', 'interview_updated'];
export const RECRUITER_EMAIL_TYPES = ['new_applicant', 'reapplied', 'withdrawn'];

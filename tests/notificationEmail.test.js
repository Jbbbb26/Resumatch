import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNotificationEmail, CANDIDATE_EMAIL_TYPES } from '../supabase/functions/send-notification-email/buildEmail.js';

test('pipeline status emails name the new stage and link to the application', () => {
  assert.ok(CANDIDATE_EMAIL_TYPES.includes('status_changed'));
  const email = buildNotificationEmail({
    notification: { type: 'status_changed', title: 'Application update', body: 'You moved to Interview.', application_id: 'app-1' },
    application: { status: 'Interview', interview_at: '2026-12-10T09:00:00Z', interview_mode: 'Video call', interview_location: 'https://meet.example.com/123' },
    companyName: 'Acme', jobTitle: 'Support Specialist', recipientName: 'Sam', appUrl: 'https://resumatch.example',
  });
  assert.match(email.subject, /interview stage/i);
  assert.match(email.message, /moved to the interview stage/i);
  assert.match(email.detailsText, /Position: Support Specialist/);
  assert.match(email.detailsText, /Application status: Interview/);
  assert.match(email.detailsText, /Company: Acme/);
  assert.equal(email.actionUrl, 'https://resumatch.example/candidate-dashboard?application=app-1');
});

test('pipeline status emails use clear copy for each candidate outcome', () => {
  for (const [status, expected] of [
    ['Screening', /reviewing your information/i],
    ['Offer', /offer stage/i],
    ['Hired', /status is now Hired/i],
    ['Rejected', /not to move forward/i],
    ['Withdrawn', /withdrawn/i],
  ]) {
    const email = buildNotificationEmail({
      notification: { type: 'status_changed', title: 'Generic notification', body: 'Generic body', application_id: 'app-1' },
      application: { status }, appUrl: 'https://resumatch.example',
    });
    assert.match(email.message, expected);
    assert.notEqual(email.subject, 'Generic notification');
    assert.match(email.detailsText, new RegExp(`Application status: ${status}`));
  }
});

test('interview update email points to the latest schedule', () => {
  const email = buildNotificationEmail({
    notification: { type: 'interview_updated', application_id: 'app-1' },
    application: { status: 'Interview', interview_at: '2026-12-10T09:00:00Z' },
    appUrl: 'https://resumatch.example',
  });
  assert.match(email.subject, /interview details/i);
  assert.match(email.message, /latest schedule/i);
  assert.match(email.detailsText, /When:/);
});

test('pipeline email escapes candidate-visible text', () => {
  const email = buildNotificationEmail({
    notification: { type: 'status_changed', application_id: 'a' },
    application: { status: 'Rejected', candidate_feedback: '<script>alert(1)</script>' },
    jobTitle: '<script>alert(2)</script>', appUrl: 'https://resumatch.example',
  });
  assert.ok(!email.detailsHtml.includes('<script>'));
  assert.match(email.detailsHtml, /&lt;script&gt;/);
  assert.ok(!email.detailsHtml.includes('<script>'));
});

test('new message email is generic and links to the conversation', () => {
  const email = buildNotificationEmail({
    notification: { type: 'new_message', body: 'Private message body', application_id: 'app-1' },
    application: { status: 'Interview', interview_at: '2026-12-10T09:00:00Z' },
    jobTitle: 'Support Specialist', appUrl: 'https://resumatch.example',
  });
  assert.equal(email.actionUrl, 'https://resumatch.example/messages?application=app-1');
  assert.match(email.subject, /new message/i);
  assert.ok(!email.message.includes('Private message body'));
  assert.ok(!email.detailsText.includes('When:'));
});

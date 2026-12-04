import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTH_EMAIL_CONTENT, AUTH_EMAIL_SUBJECTS, authEmailProblem } from '../supabase/functions/_shared/authEmailRules.js';

test('email confirmation and recovery use only six-digit Auth codes', () => {
  assert.ok(AUTH_EMAIL_SUBJECTS.signup);
  assert.ok(AUTH_EMAIL_SUBJECTS.recovery);
  assert.match(AUTH_EMAIL_CONTENT.signup.message, /confirm your email and activate your account/i);
  assert.match(AUTH_EMAIL_CONTENT.recovery.message, /resetting your password/i);
  assert.notEqual(AUTH_EMAIL_CONTENT.signup.subject, AUTH_EMAIL_CONTENT.recovery.subject);
  assert.match(AUTH_EMAIL_CONTENT.recovery.securityNote, /did not request/i);
  assert.equal(authEmailProblem({ email_action_type: 'signup', token: '012345' }), '');
  assert.equal(authEmailProblem({ email_action_type: 'recovery', token: '123456' }), '');
  assert.match(authEmailProblem({ email_action_type: 'signup', token: '12345' }), /six-digit/);
  assert.match(authEmailProblem({ email_action_type: 'signup', token: '1234567' }), /six-digit/);
  assert.match(authEmailProblem({ email_action_type: 'signup', token: '12A456' }), /six-digit/);
  assert.match(authEmailProblem({ email_action_type: 'email_change', token: '123456' }), /Unsupported/);
});

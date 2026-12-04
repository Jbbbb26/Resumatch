import assert from 'node:assert/strict';
import test from 'node:test';
import { validateJobAttachment } from '../src/data/jobAttachments.js';

test('unsupported, mismatched, empty and oversized attachments are rejected before staging', () => {
  const file = (name, type, size) => ({ name, type, size });
  assert.ok(validateJobAttachment(file('photo.png', 'image/png', 1000)));
  assert.ok(validateJobAttachment(file('document.pdf', 'text/plain', 1000)));
  assert.ok(validateJobAttachment(file('document.pdf', 'application/pdf', 0)));
  assert.ok(validateJobAttachment(file('document.pdf', 'application/pdf', 6 * 1024 * 1024)));
  assert.equal(validateJobAttachment(file('document.pdf', 'application/pdf', 1000)), '');
});

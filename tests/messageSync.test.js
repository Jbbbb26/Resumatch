import test from 'node:test';
import assert from 'node:assert/strict';
import { isOwnMessage, mergeMessages } from '../src/data/messageSync.js';

const message = (id, created_at, read_at = null) => ({ id, created_at, read_at, body: id });

test('a late initial fetch does not remove a message received live', () => {
  const live = message('new', '2026-12-05T12:01:00Z');
  const older = message('old', '2026-12-05T12:00:00Z');
  assert.deepEqual(mergeMessages([live], [older]), [older, live]);
});

test('a stale fetch cannot erase a newer read receipt', () => {
  const sent = message('sent', '2026-12-05T12:00:00Z');
  const read = { ...sent, read_at: '2026-12-05T12:01:00Z' };
  assert.deepEqual(mergeMessages([read], [sent]), [read]);
  assert.deepEqual(mergeMessages([sent], [read]), [read]);
});

test('live insert and subsequent fetch do not duplicate the same message', () => {
  const sent = message('sent', '2026-12-05T12:00:00Z');
  assert.deepEqual(mergeMessages([sent], [sent]), [sent]);
});

test('only messages sent by the signed-in user receive an outgoing read receipt', () => {
  assert.equal(isOwnMessage({ sender_id: 'recruiter' }, 'recruiter'), true);
  assert.equal(isOwnMessage({ sender_id: 'candidate' }, 'recruiter'), false);
  assert.equal(isOwnMessage({ sender_id: 'candidate' }, 'candidate'), true);
});

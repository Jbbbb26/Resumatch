import assert from 'node:assert/strict';
import test from 'node:test';
import { messageDivider, seenAgo } from '../src/data/messageTime.js';

test('read receipts show elapsed time and refresh from the read timestamp', () => {
  const now = new Date('2026-12-03T10:00:00Z').getTime();
  assert.equal(seenAgo('2026-12-03T09:59:30Z', now), 'Seen just now');
  assert.equal(seenAgo('2026-12-03T09:58:00Z', now), 'Seen 2m ago');
  assert.equal(seenAgo('2026-12-03T08:00:00Z', now), 'Seen 2h ago');
});

test('message dividers separate new days and long pauses', () => {
  assert.equal(messageDivider(null, '2026-12-03T10:00:00Z'), 'day');
  assert.equal(messageDivider('2026-12-03T10:00:00Z', '2026-12-03T10:29:00Z'), null);
  assert.equal(messageDivider('2026-12-03T10:00:00Z', '2026-12-03T10:30:00Z'), 'time');
  assert.equal(messageDivider('2026-12-03T10:00:00Z', '2026-12-04T10:00:00Z'), 'day');
});

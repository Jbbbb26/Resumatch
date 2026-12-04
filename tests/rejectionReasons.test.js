import test from 'node:test';
import assert from 'node:assert/strict';
import { REJECTION_REASONS, isRejectionReason } from '../src/data/rejectionReasons.js';

test('rejection requires one of the standard reason codes', () => {
  for (const { value } of REJECTION_REASONS) assert.equal(isRejectionReason(value), true);
  assert.equal(isRejectionReason(''), false);
  assert.equal(isRejectionReason('free text'), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { paginationParams } from '../src/data/pagination.js';

test('job pages have bounded ranges and reject malformed pagination inputs', () => {
  assert.deepEqual(paginationParams(2, 20), { page: 2, pageSize: 20, from: 20, to: 39 });
  assert.deepEqual(paginationParams('-2', '200'), { page: 1, pageSize: 100, from: 0, to: 99 });
  assert.deepEqual(paginationParams('no', 'no'), { page: 1, pageSize: 20, from: 0, to: 19 });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createMatchRefreshWorker } from '../matchRefreshWorker.js';

const quietLog = { log() {}, error() {} };

test('claimed refresh is acknowledged after every candidate succeeds', async () => {
  const calls = [];
  const supabase = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'claim_job_match_refresh') return { data: [{
      job_id: 'job-1', generation: 3, lease_token: 'token-1',
    }], error: null };
    return { data: true, error: null };
  } };
  const worker = createMatchRefreshWorker({ supabase, ai: {},
    refresh: async ({ jobId }) => { assert.equal(jobId, 'job-1'); return { total: 2, failed: 0 }; },
    log: quietLog });
  await worker.pollOnce();
  assert.deepEqual(calls.map(([name]) => name), ['claim_job_match_refresh', 'finish_job_match_refresh']);
  assert.deepEqual(calls[1][1], { p_job_id: 'job-1', p_generation: 3,
    p_token: 'token-1', p_succeeded: true });
  worker.stop();
});

test('failed candidates return the job to the retry queue', async () => {
  const calls = [];
  const supabase = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'claim_job_match_refresh') return { data: [{
      job_id: 'job-2', generation: 1, lease_token: 'token-2',
    }], error: null };
    return { data: true, error: null };
  } };
  const worker = createMatchRefreshWorker({ supabase, ai: {},
    refresh: async () => ({ total: 3, failed: 1 }), log: quietLog });
  await worker.pollOnce();
  assert.equal(calls[1][1].p_succeeded, false);
  worker.stop();
});

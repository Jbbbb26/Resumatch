import { refreshJobMatches } from './refreshJobMatches.js';

export function createMatchRefreshWorker({ supabase, ai, refresh = refreshJobMatches,
  intervalMs = 10_000, heartbeatMs = 30_000, log = console }) {
  let polling = false;
  let stopped = false;
  let timer = null;

  const rpc = async (name, args) => {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data;
  };

  const processJob = async ({ job_id: jobId, generation, lease_token: token }) => {
    let leaseLost = false;
    const heartbeat = setInterval(() => {
      rpc('renew_job_match_refresh', { p_job_id: jobId, p_token: token })
        .then((renewed) => { if (!renewed) leaseLost = true; })
        .catch((error) => { leaseLost = true; log.error('Match refresh heartbeat failed:', error); });
    }, heartbeatMs);
    heartbeat.unref?.();
    let succeeded = false;
    try {
      const result = await refresh({ supabase, ai, jobId });
      if (result.failed) throw new Error(`${result.failed} candidate analyses failed.`);
      if (leaseLost) throw new Error('The job refresh lease was lost.');
      succeeded = true;
      log.log(`Match refresh for ${jobId}: ${result.total} candidates updated.`);
    } catch (error) {
      log.error(`Match refresh for ${jobId} failed; it will be retried:`, error);
    } finally {
      clearInterval(heartbeat);
      const finished = await rpc('finish_job_match_refresh', {
        p_job_id: jobId, p_generation: generation, p_token: token, p_succeeded: succeeded,
      });
      if (!finished) log.error(`Match refresh lease for ${jobId} expired before completion.`);
    }
  };

  const pollOnce = async () => {
    if (polling || stopped) return;
    polling = true;
    try {
      const jobs = await rpc('claim_job_match_refresh', { p_limit: 2 });
      const results = await Promise.allSettled((jobs || []).map(processJob));
      for (const result of results) if (result.status === 'rejected') log.error('Match refresh completion failed:', result.reason);
    } finally {
      polling = false;
    }
  };

  return {
    pollOnce,
    start() {
      if (timer || stopped) return;
      const poll = () => pollOnce().catch((error) => log.error('Match refresh poll failed:', error));
      timer = setInterval(poll, intervalMs);
      timer.unref?.();
      poll();
    },
    stop() { stopped = true; if (timer) clearInterval(timer); timer = null; },
  };
}

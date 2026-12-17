const KEY_NAMES = ['GEMINI_API_KEY', 'RESUMATCH_1', 'RESUMATCH_2', 'RESUMATCH_3', 'RESUMATCH_4', 'RESUMATCH_5'];

export function configuredGeminiKeys(env = process.env) {
  const seen = new Set();
  return KEY_NAMES.flatMap((label) => {
    const key = String(env[label] || '').trim();
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ label, key }];
  });
}

const statusOf = (error) => Number(error?.status ?? error?.error?.code);

// Only errors about the key itself (quota used up, key refused) move on to another key.
// "Model overloaded" (5xx) and network errors affect every key alike, so they go straight
// back to the caller, which retries or switches model, instead of sidelining every key.
function cooldownFor(error) {
  const status = statusOf(error);
  if (status === 429) return 60_000;
  if (status === 401 || status === 403) return 30_000;
  return 0;
}

/** Thrown when every key is still cooling down; looks like a quota error (HTTP 429) to callers. */
function allKeysBusy(lastError) {
  const error = new Error('Every configured Gemini key is over its quota right now.');
  error.status = 429;
  error.cause = lastError;
  return error;
}

/**
 * Server-side Gemini client for the two model methods used by ResuMatch.
 * A key that is over quota or refused is skipped for a while and the next key is used;
 * other errors (invalid input, model overloaded, network) are returned without trying every key.
 */
export function createGeminiFailover({ keys, makeClient, now = Date.now, logger = console }) {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error('Configure GEMINI_API_KEY or at least one RESUMATCH_1..5 key.');
  const entries = keys.map(({ label, key }) => ({ label, client: makeClient(key), blockedUntil: 0 }));
  let preferred = 0;

  const call = async (method, args) => {
    let lastError = null;
    for (let offset = 0; offset < entries.length; offset += 1) {
      const index = (preferred + offset) % entries.length;
      const entry = entries[index];
      if (entry.blockedUntil > now()) continue;
      try {
        const result = await entry.client.models[method](args);
        preferred = index;
        return result;
      } catch (error) {
        const cooldown = cooldownFor(error);
        if (!cooldown) throw error;
        entry.blockedUntil = now() + cooldown;
        lastError = error;
        logger.warn(`Gemini ${method} failed using ${entry.label} (HTTP ${statusOf(error)}); checking another configured key.`);
      }
    }
    throw allKeysBusy(lastError);
  };

  return { models: {
    generateContent: (args) => call('generateContent', args),
    embedContent: (args) => call('embedContent', args),
  } };
}

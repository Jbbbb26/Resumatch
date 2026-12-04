/** Stable text sent to Gemini for every job, resume, and evidence embedding. */
export function normalizeForEmbedding(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
}

export function resumeEmbeddingText({ headline = '', summary = '', skills = [], experience = [], education = [] } = {}) {
  return normalizeForEmbedding(`Headline: ${headline}. Summary: ${summary}. Skills: ${skills.join(', ')}. Experience: ${JSON.stringify(experience)}. Education: ${JSON.stringify(education)}`);
}

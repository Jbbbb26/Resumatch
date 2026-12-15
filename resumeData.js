import { accountRole } from './accountRole.js';
import { resumeEmbeddingText } from './embeddingText.js';
import { profileValidation } from './src/data/profileValidation.js';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const LINK_KEYS = ['portfolio', 'linkedin', 'facebook', 'github'];

function validRows(rows, fields) {
  return Array.isArray(rows) && rows.length <= 50 && rows.every((row) =>
    row && typeof row === 'object' && !Array.isArray(row)
    && fields.every((field) => typeof row[field] === 'string')
    && (!Object.hasOwn(row, 'responsibilities') ||
      (Array.isArray(row.responsibilities) && row.responsibilities.every((item) => typeof item === 'string'))));
}

export function validateResumeEdit(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || typeof body.phone !== 'string' || typeof body.location !== 'string'
    || (body.headline !== undefined && typeof body.headline !== 'string')
    || (body.summary !== undefined && typeof body.summary !== 'string')
    || !body.links || typeof body.links !== 'object' || Array.isArray(body.links)
    || !LINK_KEYS.every((key) => typeof body.links[key] === 'string')
    || !validRows(body.experience, ['title', 'company', 'startDate', 'endDate'])
    || !validRows(body.education, ['degree', 'school', 'year'])
    || !Array.isArray(body.skills) || body.skills.some((skill) => typeof skill !== 'string')) {
    return 'The edited resume data is invalid.';
  }
  const errors = profileValidation(body.phone, body.location, body.links,
    body.experience, body.education, body.skills, body.headline ?? '', body.summary ?? '');
  return Object.values(errors).find(Boolean) || '';
}

export function createUpdateResumeDataHandler({ supabase, ai }) {
  return async (req, res) => {
    if (accountRole(req.user) !== 'job_seeker') {
      return res.status(403).json({ success: false, message: 'Only candidate accounts can edit a resume.' });
    }
    const error = validateResumeEdit(req.body);
    if (error) return res.status(422).json({ success: false, message: error });

    try {
      const { data: profile, error: readError } = await supabase.from('candidate_profiles')
        .select('resume_data').eq('id', req.user.id).maybeSingle();
      if (readError) throw readError;
      if (!profile) return res.status(404).json({ success: false, message: 'Candidate profile is unavailable.' });

      const { experience, education, skills, phone, location, links } = req.body;
      const previous = profile.resume_data || {};
      const headline = req.body.headline ?? previous.headline ?? '';
      const summary = req.body.summary ?? previous.summary ?? previous.professionalSummary ?? '';
      // Rebuild even if the visible fields did not change: older manual edits
      // could have left a stale embedding behind.
      let vector = null;
      if (headline.trim() || summary.trim() || experience.length || education.length || skills.length) {
        const result = await ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: resumeEmbeddingText({ headline, summary, experience, education, skills }),
        });
        vector = result?.embeddings?.[0]?.values;
        if (!Array.isArray(vector) || !vector.length) throw new Error('Embedding service returned no vector.');
      }

      const resumeData = { ...previous, headline: headline.trim(), summary: summary.trim(), experience, education, skills, links };
      const { data: saved, error: saveError } = await supabase.from('candidate_profiles').update({
        resume_data: resumeData,
        experience,
        education,
        skills,
        phone,
        location,
        resume_embedding: vector,
        last_synced: new Date().toISOString(),
      }).eq('id', req.user.id).select('id').maybeSingle();
      if (saveError) throw saveError;
      if (!saved) return res.status(404).json({ success: false, message: 'Candidate profile is unavailable.' });
      return res.json({ success: true });
    } catch (cause) {
      console.error('Resume edit failed:', cause);
      return res.status(500).json({ success: false, message: 'Could not save the edited resume. Please try again.' });
    }
  };
}

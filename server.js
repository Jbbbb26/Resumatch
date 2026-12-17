import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { configuredGeminiKeys, createGeminiFailover } from './geminiFailover.js';
import { analyzeJobsForCandidate, jobEmbeddingText, matchErrorResponse } from './matchAnalysis.js';
import { EXPERIENCE_LEVELS, JOB_CATEGORIES, SALARY_MAX_ALLOWED } from './src/data/jobOptions.js';
import { validateJobFields, validateSalary } from './src/data/validation.js';
import { normalizeSkillTags } from './src/data/jobSkills.js';
import dns from 'node:dns';
import { ACCOUNT_DELETED_MESSAGE, isAccountDeleted } from './accountStatus.js';
import { createLoginHandler } from './loginLimiter.js';
import { createEmailDomainCheck } from './emailDomainCheck.js';
import { createApplicantLocationsHandler } from './applicantLocations.js';
import { createParseResumeHandler } from './resumeParser.js';
import { createUpdateResumeDataHandler } from './resumeData.js';
import { createMatchRefreshWorker } from './matchRefreshWorker.js';
import { createSubmitApplicationHandler } from './submitApplication.js';
import { accountRole, createClaimRoleHandler } from './accountRole.js';
import { paginationParams } from './src/data/pagination.js';

// Prefer IPv4 when a host has both IPv4 and IPv6 addresses. Flaky home IPv6
// otherwise causes intermittent "fetch failed" errors when calling Gemini.
dns.setDefaultResultOrder('ipv4first');

dotenv.config();

const app = express();
// Behind Render's proxy: trust one hop so req.ip is the visitor's real address
// (used by the sign-in attempt limits). Override with TRUST_PROXY if needed.
app.set('trust proxy', Number.isNaN(Number(process.env.TRUST_PROXY)) ? process.env.TRUST_PROXY : Number(process.env.TRUST_PROXY ?? 1));
// CORS: only the frontend origins listed in CORS_ORIGINS may call the API.
// Comma-separated; an entry starting with "*." matches any subdomain, e.g.
// CORS_ORIGINS=https://resumatch.vercel.app,*.vercel.app,http://localhost:5173
// If CORS_ORIGINS is empty every origin is allowed (convenient for local dev only).
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
const isAllowedOrigin = (origin) => allowedOrigins.some((allowed) =>
  allowed.startsWith('*.') ? new URL(origin).hostname.endsWith(allowed.slice(1)) : origin === allowed);

// Log every request: method, path, status and duration (no headers or bodies).
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - start}ms`));
  next();
});

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.length === 0 || isAllowedOrigin(origin)) return callback(null, true);
    callback(new Error(`Origin ${origin} is not allowed by CORS`));
  },
}));
app.use(express.json());

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY'];
const missingEnv = REQUIRED_ENV.filter((name) => !process.env[name]);
const geminiKeys = configuredGeminiKeys();
if (!geminiKeys.length) missingEnv.push('GEMINI_API_KEY (or RESUMATCH_1..5)');
if (missingEnv.length) {
  console.error(`Missing environment variables: ${missingEnv.join(', ')}. Set them in Render > Environment (or .env locally).`);
  process.exit(1);
}

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// Uses GEMINI_API_KEY and RESUMATCH_1..5: when one key is over its quota the next one is used.
const ai = createGeminiFailover({ keys: geminiKeys, makeClient: (apiKey) => new GoogleGenAI({ apiKey }) });
console.log(`Gemini keys configured: ${geminiKeys.map(({ label }) => label).join(', ')}`);

// Verifies the Supabase access token sent by the frontend (Authorization: Bearer <token>)
// and attaches the signed-in user to req.user.
const requireUser = async (req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ success: false, message: 'Please sign in again.' });

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return res.status(401).json({ success: false, message: 'Your session has expired. Please sign in again.' });
  if (!data.user.email_confirmed_at) return res.status(403).json({ success: false, message: 'Confirm your email before using this account.' });

  try {
    if (await isAccountDeleted(supabase, data.user.id)) return res.status(403).json({ success: false, message: ACCOUNT_DELETED_MESSAGE });
  } catch (statusError) {
    console.error('Account status error:', statusError?.message || statusError);
    return res.status(503).json({ success: false, message: 'Your account could not be checked. Please try again shortly.' });
  }

  req.user = data.user;
  next();
};

// The role comes from app_metadata, which only the server can write (see accountRole.js).
const requireRecruiter = (req, res, next) => accountRole(req.user) === 'recruiter'
  ? next() : res.status(403).json({ success: false, message: 'Only recruiter accounts can manage jobs.' });
const JOB_FIELDS = ['title', 'location', 'work_type', 'employment_type', 'description', 'requirements'];
const SKILL_FIELDS = ['required_skills', 'preferred_skills'];
const HIRING_STATUSES = ['open', 'closed'];

// Optional fields: send '' or null to clear them.
const CHOICE_FIELDS = { experience_level: EXPERIENCE_LEVELS, job_category: JOB_CATEGORIES };
const SALARY_FIELDS = ['salary_min', 'salary_max'];

// Returns { job, error }. Only known fields are copied from the request body.
const pickJobFields = (body = {}) => {
  const job = {};
  for (const field of JOB_FIELDS) {
    if (typeof body[field] === 'string') job[field] = body[field].trim();
  }
  for (const field of SKILL_FIELDS) {
    if (!(field in body)) continue;
    const tags = normalizeSkillTags(body[field]);
    if (!tags) return { job, error: `Invalid ${field.replace('_', ' ')}.` };
    job[field] = tags;
  }
  for (const [field, allowed] of Object.entries(CHOICE_FIELDS)) {
    if (!(field in body)) continue;
    const value = typeof body[field] === 'string' ? body[field].trim() : body[field];
    if (value === '' || value === null) job[field] = null;
    else if (allowed.includes(value)) job[field] = value;
    else return { job, error: `Invalid ${field.replace('_', ' ')}.` };
  }
  for (const field of SALARY_FIELDS) {
    if (!(field in body)) continue;
    const raw = body[field];
    if (raw === '' || raw === null) { job[field] = null; continue; }
    const salaryError = validateSalary(raw, field === 'salary_min' ? 'Minimum salary' : 'Maximum salary', SALARY_MAX_ALLOWED);
    if (salaryError) return { job, error: salaryError };
    const value = Number(String(raw).replaceAll(',', ''));
    job[field] = value;
  }
  if (job.salary_min != null && job.salary_max != null && job.salary_max < job.salary_min) {
    return { job, error: 'Maximum salary must be at least the minimum salary.' };
  }
  return { job, error: null };
};

const embedJob = async (job) => {
  const textToEmbed = jobEmbeddingText(job);
  const embeddingResult = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: textToEmbed
  });
  return embeddingResult.embeddings[0].values;
};
// Root page; Render checks /api/health (below) to know the deploy is up.
app.get('/', (req, res) => res.send('ResuMatch API is running.'));
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Sign-up calls this first, so a mistyped or disposable address (or, for a recruiter,
// a free email service) is refused before a code is sent to it. The Auth email hook
// applies the same rules to sign-ups that skip this check.
const checkEmailDomain = createEmailDomainCheck();
app.post('/api/check-email', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  const role = req.body?.role === 'recruiter' ? 'recruiter' : undefined;
  const message = await checkEmailDomain(email, role);
  return message ? res.status(422).json({ success: false, message }) : res.json({ success: true });
});

// Google sign-up: sets the account's role once, after the work-email check.
app.post('/api/account/role', requireUser, createClaimRoleHandler({ supabase, checkEmailDomain }));

// Email + password sign-in with attempt limits (see loginLimiter.js).
// A fresh client is used per request so a user's session never replaces the
// service-role key on the shared `supabase` client.
app.post('/api/login', createLoginHandler({
  supabase,
  checkEmailDomain,
  secret: process.env.LOGIN_HASH_SECRET || process.env.SUPABASE_SERVICE_KEY,
  createAuthClient: () => createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  ),
}));
app.post('/api/post-job', requireUser, requireRecruiter, async (req, res) => {
  const { job, error: fieldError } = pickJobFields(req.body);
  const draftId = req.body?.draftId;
  if (draftId != null && (typeof draftId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(draftId))) {
    return res.status(400).json({ success: false, message: 'Invalid listing draft ID.' });
  }
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  const validationError = Object.values(validateJobFields(job)).find(Boolean);
  if (validationError) return res.status(400).json({ success: false, message: validationError });

  try {
    if (draftId) {
      const { data: existing, error } = await supabase.from('job_postings').select('*')
        .eq('id', draftId).eq('recruiter_id', req.user.id).maybeSingle();
      if (error) throw error;
      if (existing) return res.json({ success: true, data: existing, reused: true });
    }
    const vectorArray = await embedJob(job);

    const payload = {
      ...job,
      ...(draftId ? { id: draftId, publication_pending: true } : {}),
      recruiter_id: req.user.id,
      status: 'active', hiring_status: draftId ? 'closed' : 'open', is_archived: Boolean(draftId),
      archived_at: null, closed_at: null, job_embedding: vectorArray,
    };
    const { data, error } = await supabase
      .from('job_postings')
      .insert([payload])
      .select()
      .single();

    if (error) throw new Error(`Database insert failed: ${error.message}`);

    res.json({ success: true, data: data });

  } catch (error) {
    console.error("Job Posting Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Recruiters can filter their own listings; archived jobs are excluded by default.
app.get('/api/jobs', requireUser, requireRecruiter, async (req, res) => {
  const status = req.query.status || 'all';
  if (!['open', 'closed', 'archived', 'drafts', 'all'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status must be open, closed, archived, drafts, or all.' });
  }

  try {
    const { page, pageSize, from, to } = paginationParams(req.query.page, req.query.limit);
    let query = supabase
      .from('job_postings')
      .select('*', { count: 'exact' })
      .eq('recruiter_id', req.user.id)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (status === 'open') query = query.eq('is_archived', false).eq('hiring_status', 'open');
    if (status === 'closed') query = query.eq('is_archived', false).eq('hiring_status', 'closed');
    if (status === 'archived') query = query.eq('is_archived', true).eq('publication_pending', false);
    if (status === 'drafts') query = query.eq('publication_pending', true);
    if (status === 'all') query = query.eq('is_archived', false);

    const { data, error, count } = await query;
    if (error) throw new Error(`Database query failed: ${error.message}`);
    res.json({ success: true, data, page, pageSize, totalCount: count || 0,
      hasMore: to + 1 < (count || 0) });
  } catch (error) {
    console.error('Job List Error:', error);
    res.status(500).json({ success: false, message: 'Unable to load job listings.' });
  }
});

const updateOwnedJob = async (req, res, updates, operation, requireUnarchived = false) => {
  try {
    let query = supabase
      .from('job_postings')
      .update(updates)
      .eq('id', req.params.id)
      .eq('recruiter_id', req.user.id)
      .eq('publication_pending', false);
    if (requireUnarchived) query = query.eq('is_archived', false);
    const { data, error } = await query.select().maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return res.status(404).json({ success: false, message: 'Job listing not found or it must be restored first.' });
    return res.json({ success: true, data });
  } catch (error) {
    console.error(`${operation} Error:`, error);
    return res.status(500).json({ success: false, message: `Unable to ${operation.toLowerCase()} this listing.` });
  }
};

app.patch('/api/jobs/:id/archive', requireUser, requireRecruiter, async (req, res) => {
  return updateOwnedJob(req, res, { is_archived: true, archived_at: new Date().toISOString() }, 'Archive Job');
});

app.patch('/api/jobs/:id/restore', requireUser, requireRecruiter, async (req, res) => {
  // A restored listing is always open again, even if it was closed before it was archived.
  return updateOwnedJob(req, res, { is_archived: false, archived_at: null, hiring_status: 'open', closed_at: null }, 'Restore Job');
});

app.patch('/api/jobs/:id/hiring-status', requireUser, requireRecruiter, async (req, res) => {
  const { hiringStatus } = req.body || {};
  if (!HIRING_STATUSES.includes(hiringStatus)) {
    return res.status(400).json({ success: false, message: 'Hiring status must be open or closed.' });
  }

  const updates = {
    hiring_status: hiringStatus,
    closed_at: hiringStatus === 'closed' ? new Date().toISOString() : null,
  };
  return updateOwnedJob(req, res, updates, 'Update Hiring Status', true);
});

app.patch('/api/jobs/:id/publish', requireUser, requireRecruiter, async (req, res) => {
  const { data, error } = await supabase.from('job_postings')
    .update({ publication_pending: false, is_archived: false, hiring_status: 'open' })
    .eq('id', req.params.id).eq('recruiter_id', req.user.id).eq('publication_pending', true)
    .select().maybeSingle();
  if (error) return res.status(500).json({ success: false, message: 'Could not publish this draft. Try again.' });
  if (data) return res.json({ success: true, data });
  const { data: existing } = await supabase.from('job_postings').select('*')
    .eq('id', req.params.id).eq('recruiter_id', req.user.id)
    .eq('publication_pending', false).eq('is_archived', false).maybeSingle();
  return existing ? res.json({ success: true, data: existing })
    : res.status(404).json({ success: false, message: 'Listing draft was not found.' });
});

// Edit an existing job listing. Only the recruiter who owns it can update it.
// The match vector is regenerated so candidate match scores reflect the new details.
app.put('/api/jobs/:id', requireUser, requireRecruiter, async (req, res) => {
  const { job: updates, error: fieldError } = pickJobFields(req.body);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if ('title' in updates && !updates.title) {
    return res.status(400).json({ success: false, message: 'Job title is required.' });
  }

  try {
    const { data: existing, error: findError } = await supabase
      .from('job_postings')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (findError) throw new Error(findError.message);
    if (!existing) return res.status(404).json({ success: false, message: 'Job listing not found.' });
    if (existing.recruiter_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'This listing belongs to another company workspace.' });
    }

    const merged = { ...existing, ...updates };
    const validationError = Object.values(validateJobFields(merged)).find(Boolean);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    const textChanged = ['title', 'work_type', 'employment_type', 'description', 'requirements', ...SKILL_FIELDS]
      .some((field) => field in updates && JSON.stringify(updates[field]) !== JSON.stringify(existing[field]));
    if (textChanged) updates.job_embedding = await embedJob(merged);

    const { data, error } = await supabase
      .from('job_postings')
      .update(updates)
      .eq('id', req.params.id)
      .eq('recruiter_id', req.user.id)
      .select()
      .single();

    if (error) throw new Error(`Database update failed: ${error.message}`);

    res.json({ success: true, data });
  } catch (error) {
    console.error("Job Update Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Read a candidate's PDF resume with Gemini. Failures return a reason and a
// next step for the candidate (see resumeParser.js).
const parseResume = createParseResumeHandler({ supabase, ai });
app.put('/api/resume', requireUser, express.raw({ type: 'application/pdf', limit: 10 * 1024 * 1024 }), parseResume);
app.put('/api/resume-data', requireUser, createUpdateResumeDataHandler({ supabase, ai }));
app.get('/api/applicant-locations', requireUser, requireRecruiter, createApplicantLocationsHandler({ supabase }));
app.post('/api/applications', requireUser, createSubmitApplicationHandler({ supabase, ai }));

// Per-requirement match analysis for the signed-in candidate (see matchAnalysis.js).
// Body: { jobIds: string[] } (max 25). Returns { success, data: { [jobId]: analysis } }.
app.post('/api/match-analysis', requireUser, async (req, res) => {
  if (accountRole(req.user) !== 'job_seeker') {
    return res.status(403).json({ success: false, message: 'Only candidate accounts have match analysis.' });
  }
  const jobIds = [...new Set(Array.isArray(req.body?.jobIds) ? req.body.jobIds : [])]
    .filter((id) => typeof id === 'string' && id.length <= 64)
    .slice(0, 25);
  if (!jobIds.length) return res.json({ success: true, data: {} });

  try {
    const data = await analyzeJobsForCandidate({ supabase, ai, candidateId: req.user.id, jobIds });
    res.json({ success: true, data });
  } catch (error) {
    console.error('Match Analysis Error:', error.message, '\n  cause:', error.cause?.cause || error.cause || 'none');
    const { status, message } = matchErrorResponse(error);
    res.status(status).json({ success: false, message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend AI Server running on port ${PORT}`);
  if (process.env.MATCH_REFRESH_WORKER_ENABLED !== 'false') {
    createMatchRefreshWorker({ supabase, ai }).start();
  }
});

#!/usr/bin/env node
// Reset and seed realistic demo data for the final presentation.
//
//   node scripts/seed-demo.js --dry-run                       check the data offline, no network
//   node scripts/seed-demo.js --project <ref> --reset         delete the demo data only
//   node scripts/seed-demo.js --project <ref>                 delete, then seed again (clean state)
//
// Reads SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY)
// and GEMINI_API_KEY (or RESUMATCH_1..5) from .env, plus:
//   SEED_PASSWORD   password for every demo account (8–72 chars, upper, lower, number). Required.
//   SEED_INBOX      optional real inbox, e.g. team@gmail.com. Demo accounts become
//                   team+maria@gmail.com etc. and keep e-mail notifications on.
//                   Without it, accounts use @resumatch-demo.test and e-mails stay off.
//
// --project must equal the project ref in SUPABASE_URL, so the script cannot run
// against a database by accident. Only accounts created by this script (marked
// user_metadata.seed = "resumatch-demo") and the data they own are deleted.

import dotenv from 'dotenv';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { analyzeJobsForCandidate, jobEmbeddingText, EMBEDDING_MODEL } from '../matchAnalysis.js';
import { resumeEmbeddingText } from '../embeddingText.js';
import { configuredGeminiKeys, createGeminiFailover } from '../geminiFailover.js';
import { buildApplicationSnapshot, getMissingInformation } from '../src/data/applicationSnapshot.js';
import { resolveActiveResume, uploadResumeVersion } from '../src/data/activeResume.js';
import { folderOwnerId } from '../src/data/readableFileName.js';
import { matchSnapshotFromAnalysis } from '../src/data/applicationMatchSnapshot.js';
import { STATUS_BY_STAGE } from '../src/data/pipelineStages.js';
import { validatePassword } from '../src/data/validation.js';
import { APPLICANTS, APPLICATIONS, COMPANIES, JOBS, MESSAGES, SAVED_JOBS, STAGE_PATHS, daysAgo, daysAhead } from './seed-demo/data.js';
import { renderResume } from './seed-demo/pdf.js';
import { validateSeedData } from './seed-demo/validate.js';

dotenv.config({ quiet: true });

export const SEED_MARKER = 'resumatch-demo';
const RESUME_DIR = 'tmp/demo-resumes';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const log = (...parts) => console.log(...parts);
const step = (title) => log(`\n== ${title}`);

export function emailFor(key, inbox = process.env.SEED_INBOX) {
  if (inbox) {
    const [local, domain] = inbox.split('@');
    return `${local}+${key}@${domain}`;
  }
  return `${key}@resumatch-demo.test`;
}

const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};

// ---------------------------------------------------------------- reset

async function listSeedUsers(admin) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`List users: ${error.message}`);
    users.push(...data.users.filter((user) => user.user_metadata?.seed === SEED_MARKER));
    if (data.users.length < 200) return users;
  }
}

async function removeStorageFolder(admin, bucket, prefix) {
  const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error || !data?.length) return 0;
  let removed = 0;
  const files = [];
  for (const item of data) {
    const path = `${prefix}/${item.name}`;
    if (item.id === null) removed += await removeStorageFolder(admin, bucket, path); // a folder
    else files.push(path);
  }
  if (files.length) {
    const { error: removeError } = await admin.storage.from(bucket).remove(files);
    if (removeError) throw new Error(`Remove ${bucket} files: ${removeError.message}`);
  }
  return removed + files.length;
}

/** Removes every folder under parent that belongs to one of ids (<Name>_<id> or a bare <id>). */
async function removeOwnedFolders(admin, bucket, parent, ids) {
  const owners = new Set(ids.map((id) => String(id).toLowerCase()));
  const { data, error } = await admin.storage.from(bucket).list(parent, { limit: 1000 });
  if (error || !data?.length) return 0;
  let removed = 0;
  for (const item of data) {
    if (item.id === null && owners.has(folderOwnerId(item.name))) {
      removed += await removeStorageFolder(admin, bucket, parent ? `${parent}/${item.name}` : item.name);
    }
  }
  return removed;
}

const SOFT_DELETED = ['applications', 'job_postings', 'candidate_profiles', 'employers'];

async function resetDemo(admin) {
  step('Removing previous demo data');
  const users = await listSeedUsers(admin);
  if (!users.length) { log('No demo accounts found.'); return; }
  const ids = users.map((user) => user.id);
  const jobIds = (must(await admin.from('job_postings').select('id').in('recruiter_id', ids), 'Read demo jobs') || []).map((job) => job.id);

  const others = jobIds.length ? must(await admin.from('applications').select('id').in('job_id', jobIds)
    .not('candidate_id', 'in', `(${ids.join(',')})`), 'Read other applications') : [];
  if (others.length) log(`Note: ${others.length} application(s) from non-demo accounts to demo jobs will also be removed.`);

  const del = async (table, column, values) => {
    if (!values.length) return;
    // These tables keep deleted rows, so demo rows have to be erased explicitly.
    if (SOFT_DELETED.includes(table)) {
      const rows = must(await admin.from(table).select('id').in(column, values), `Read ${table}`);
      must(await admin.rpc('permanently_delete', { p_table: table, p_ids: rows.map((row) => row.id) }), `Delete ${table}`);
      return;
    }
    must(await admin.from(table).delete().in(column, values), `Delete ${table}`);
  };
  // Children first. Stage history and messages are deleted explicitly: on staging
  // their foreign keys do not cascade from applications.
  await del('notifications', 'user_id', ids);
  await del('notifications', 'job_id', jobIds);
  const appIds = [...new Set([
    ...(must(await admin.from('applications').select('id').in('candidate_id', ids), 'Read demo applications') || []),
    ...(jobIds.length ? must(await admin.from('applications').select('id').in('job_id', jobIds), 'Read job applications') || [] : []),
  ].map((row) => row.id))];
  await del('notifications', 'application_id', appIds);
  await del('messages', 'application_id', appIds);
  await del('application_stage_history', 'application_id', appIds);
  await del('applications', 'candidate_id', ids);
  await del('applications', 'job_id', jobIds);
  await del('saved_jobs', 'candidate_id', ids);
  await del('saved_jobs', 'job_posting_id', jobIds);
  await del('job_match_analysis', 'candidate_id', ids);
  await del('job_match_analysis', 'job_id', jobIds);
  await del('job_match_refresh_queue', 'job_id', jobIds);
  await del('job_listing_attachments', 'job_id', jobIds);
  await del('job_postings', 'id', jobIds);
  await del('candidate_profiles', 'id', ids);
  await del('employers', 'id', ids);
  await del('notification_preferences', 'user_id', ids);

  let files = 0;
  files += await removeOwnedFolders(admin, 'resumes', 'versions', ids);
  files += await removeOwnedFolders(admin, 'profile-photos', '', ids);
  files += await removeOwnedFolders(admin, 'company-media', '', ids);
  files += await removeOwnedFolders(admin, 'job-attachments', '', ids);
  for (const user of users) {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`Delete account ${user.email}: ${error.message}`);
  }
  log(`Removed ${users.length} accounts, ${jobIds.length} jobs and ${files} stored files.`);
}

// ---------------------------------------------------------------- seed

async function createAccount(admin, { key, fullName, role, companyName }, password) {
  const email = emailFor(key);
  const data = must(await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { role },
    user_metadata: { role, full_name: fullName, company_name: companyName || null, seed: SEED_MARKER },
  }), `Create account ${email}`);
  // Keep e-mail notifications off while seeding so EmailJS quota is not used.
  must(await admin.from('notification_preferences').upsert({ user_id: data.user.id, application_emails: false, message_emails: false }), 'Save e-mail preferences');
  return { ...data.user, key, fullName, email };
}

async function signIn(url, anonKey, email, password) {
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  must(await client.auth.signInWithPassword({ email, password }), `Sign in ${email}`);
  return client;
}

async function embed(ai, text) {
  const result = await ai.models.embedContent({ model: EMBEDDING_MODEL, contents: text });
  const vector = result?.embeddings?.[0]?.values;
  if (!Array.isArray(vector) || !vector.length) throw new Error('Gemini returned no embedding.');
  return vector;
}

async function seedDemo({ admin, ai, url, anonKey, password }) {
  const accounts = {};
  const sessions = {};

  step('Companies and recruiters');
  for (const company of COMPANIES) {
    const user = await createAccount(admin, { ...company.recruiter, role: 'recruiter', companyName: company.details.companyName }, password);
    // The sign-up trigger may already have made this row; fill it in either way.
    must(await admin.from('employers').upsert({ id: user.id, email: user.email, ...company.details }, { onConflict: 'id' }), `Create company ${company.key}`);
    accounts[company.key] = user;
    accounts[company.recruiter.key] = user;
    sessions[company.key] = await signIn(url, anonKey, user.email, password);
    log(`  ${company.details.companyName} — ${user.email}`);
  }

  step('Job listings (embedding each one with Gemini)');
  const jobs = {};
  for (const job of JOBS) {
    const { key, company, created, state, ...fields } = job;
    const vector = await embed(ai, jobEmbeddingText(fields));
    const row = must(await admin.from('job_postings').insert({
      ...fields, location: fields.location || null,
      recruiter_id: accounts[company].id, status: 'active', hiring_status: 'open', is_archived: false,
      created_at: daysAgo(created), job_embedding: vector,
    }).select('id,title').single(), `Create job ${key}`);
    jobs[key] = { ...row, ...job };
    log(`  ${row.title}`);
  }

  step('Applicants and resumes');
  mkdirSync(RESUME_DIR, { recursive: true });
  for (const person of APPLICANTS) {
    const user = await createAccount(admin, { ...person, role: 'job_seeker' }, password);
    const [firstName, ...rest] = person.fullName.split(' ');
    const pdf = renderResume(person, user.email);
    const fileName = `${person.fullName.replace(/\s+/g, '_')}_Resume.pdf`;
    writeFileSync(`${RESUME_DIR}/${fileName}`, pdf);
    const { path, error: uploadError } = await uploadResumeVersion(admin.storage.from('resumes'), user.id, person.fullName, pdf);
    if (uploadError) throw new Error(`Upload resume ${person.key}: ${uploadError.message}`);
    const vector = await embed(ai, resumeEmbeddingText(person));
    // Upsert for the same reason as the company row above.
    must(await admin.from('candidate_profiles').upsert({
      id: user.id, email: user.email, firstName, lastName: rest.join(' '),
      phone: person.phone, location: person.location,
      skills: person.skills, experience: person.experience, education: person.education,
      resume_data: {
        headline: person.headline, summary: person.summary, skills: person.skills,
        experience: person.experience, education: person.education, links: person.links,
        activeFile: { name: path, metadata: { size: pdf.length } }, originalFileName: fileName,
      },
      resume_embedding: vector, resume_status: 'Parsed successfully', last_synced: new Date().toISOString(),
    }, { onConflict: 'id' }), `Create profile ${person.key}`);
    accounts[person.key] = user;
    sessions[person.key] = await signIn(url, anonKey, user.email, password);
    log(`  ${person.fullName} (${person.location})`);
  }

  step('Applications (scored with the real matching engine)');
  const applications = {};
  for (const plan of APPLICATIONS) {
    const job = jobs[plan.job];
    const user = accounts[plan.applicant];
    const recruiter = sessions[job.company];
    const profile = must(await admin.from('candidate_profiles').select('*').eq('id', user.id).single(), 'Read profile');
    const { file } = await resolveActiveResume(admin, user.id, profile);
    const snapshot = buildApplicationSnapshot(profile, user, file);
    const missing = getMissingInformation(snapshot);
    if (missing.length) throw new Error(`${plan.applicant} is missing: ${missing.join(', ')}`);
    const analysis = (await analyzeJobsForCandidate({ supabase: admin, ai, candidateId: user.id, jobIds: [job.id] }))[job.id];
    const matchAnalysis = matchSnapshotFromAnalysis(analysis);
    if (!matchAnalysis) throw new Error(`No match score for ${plan.applicant} → ${plan.job}`);
    // The same database function the API uses for Quick Apply.
    const app = must(await admin.rpc('submit_reviewed_application', {
      p_candidate_id: user.id, p_job_id: job.id, p_match_score: analysis.score,
      p_applicant_details: { ...snapshot, resumeFilePath: file.name, shareConsent: true, matchAnalysis },
    }), `Apply ${plan.applicant} → ${plan.job}`);
    const id = Array.isArray(app) ? app[0].id : app.id;
    applications[`${plan.applicant}:${plan.job}`] = id;

    // Recruiter moves the card forward as they would in the pipeline (RLS and triggers apply).
    let status = 'Applied';
    for (const stage of STAGE_PATHS[plan.stage]) {
      const changes = { stage, status: STATUS_BY_STAGE[stage] };
      if (stage === 'rejected') Object.assign(changes, { rejection_reason: plan.reason, candidate_feedback: plan.feedback || null });
      if (stage === 'interview') {
        // Offer and Hired plans pass through Interview without their own details.
        const interview = plan.interview || { inDays: 1, mode: 'Video call', location: 'https://meet.resumatch-demo.test/interview', notes: 'Final interview.' };
        Object.assign(changes, {
          interview_at: daysAhead(interview.inDays), interview_mode: interview.mode,
          interview_location: interview.location, interview_notes: interview.notes,
        });
      }
      must(await recruiter.from('applications').update(changes).eq('id', id).eq('status', status).select('id').single(),
        `Move ${plan.applicant} → ${stage}`);
      status = changes.status;
    }
    if (plan.stage === 'withdrawn') {
      must(await sessions[plan.applicant].rpc('withdraw_application', { p_application_id: id }), `Withdraw ${plan.applicant}`);
    }

    // Spread dates so lists, "date applied" filters and the heatmap look realistic.
    const appliedAt = daysAgo(plan.applied);
    const steps = STAGE_PATHS[plan.stage].length;
    must(await admin.from('applications').update({
      applied_at: appliedAt,
      status_updated_at: daysAgo(Math.max(plan.applied - Math.max(steps, 1) * 2, 0)),
    }).eq('id', id), 'Set application dates');
    const history = must(await admin.from('application_stage_history').select('id').eq('application_id', id).order('id'), 'Read history') || [];
    for (const [index, row] of history.entries()) {
      must(await admin.from('application_stage_history').update({ changed_at: daysAgo(Math.max(plan.applied - index * 2, 0)) }).eq('id', row.id), 'Set history date');
    }
    log(`  ${user.fullName} → ${job.title}: ${analysis.score}% → ${plan.stage}`);
  }

  step('Closed and archived listings');
  for (const job of Object.values(jobs)) {
    if (job.state === 'closed') must(await admin.from('job_postings').update({ hiring_status: 'closed', closed_at: daysAgo(10) }).eq('id', job.id), 'Close job');
    if (job.state === 'archived') must(await admin.from('job_postings').update({ is_archived: true, archived_at: daysAgo(20), hiring_status: 'closed', closed_at: daysAgo(25) }).eq('id', job.id), 'Archive job');
  }

  step('Messages and saved jobs');
  for (const conversation of MESSAGES) {
    const id = applications[`${conversation.applicant}:${conversation.job}`];
    const recruiter = sessions[jobs[conversation.job].company];
    const applicant = sessions[conversation.applicant];
    for (const [index, [from, body]] of conversation.thread.entries()) {
      const sender = from === 'recruiter' ? recruiter : applicant;
      const reader = from === 'recruiter' ? applicant : recruiter;
      const { data: { user } } = await sender.auth.getUser();
      must(await sender.from('messages').insert({ application_id: id, sender_id: user.id, recipient_id: user.id, body }), 'Send message');
      if (index < conversation.thread.length - 1) must(await reader.rpc('mark_conversation_read', { p_application_id: id }), 'Mark read');
    }
  }
  for (const saved of SAVED_JOBS) {
    must(await sessions[saved.applicant].from('saved_jobs').insert({ candidate_id: accounts[saved.applicant].id, job_posting_id: jobs[saved.job].id }), 'Save job');
  }

  if (process.env.SEED_INBOX) {
    const ids = Object.values(accounts).map((user) => user.id);
    must(await admin.from('notification_preferences').update({ application_emails: true, message_emails: true }).in('user_id', [...new Set(ids)]), 'Turn e-mails on');
  }
  for (const client of Object.values(sessions)) await client.auth.signOut();
  return accounts;
}

function printCard(accounts) {
  step('Demo accounts (password: the SEED_PASSWORD you set)');
  log('Recruiter / Employer');
  for (const company of COMPANIES) log(`  ${company.details.companyName.padEnd(30)} ${accounts[company.key].email}`);
  log('Applicant');
  for (const person of APPLICANTS) log(`  ${person.fullName.padEnd(30)} ${accounts[person.key].email}`);
  log(`\nResume PDFs for live upload: ${RESUME_DIR}/`);
}

// ---------------------------------------------------------------- main

async function main() {
  const problems = validateSeedData();
  if (problems.length) {
    console.error('Seed data is invalid:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  if (flag('--dry-run')) {
    log(`Seed data OK: ${COMPANIES.length} companies, ${JOBS.length} jobs, ${APPLICANTS.length} applicants, ${APPLICATIONS.length} applications.`);
    return;
  }

  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const ref = (url || '').replace(/^https:\/\//, '').split('.')[0];
  if (!url || !serviceKey || !anonKey) throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_KEY and SUPABASE_ANON_KEY in .env.');
  if (!option('--project') || option('--project') !== ref) {
    throw new Error(`Refusing to run. Pass --project ${ref} to confirm this is the Supabase project you want to reset (use Staging, not Production).`);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  await resetDemo(admin);
  if (flag('--reset')) return;

  const password = process.env.SEED_PASSWORD;
  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(`SEED_PASSWORD: ${passwordError}`);
  const keys = configuredGeminiKeys();
  if (!keys.length) throw new Error('Set GEMINI_API_KEY (or RESUMATCH_1..5) to embed jobs and resumes.');
  const ai = createGeminiFailover({ keys, makeClient: (apiKey) => new GoogleGenAI({ apiKey }) });

  const accounts = await seedDemo({ admin, ai, url, anonKey, password });
  printCard(accounts);
  log('\nDone. Start the API (npm run dev) so the match-refresh worker can finish any queued scores.');
}

main().catch((error) => {
  console.error(`\nSeed failed: ${error.message}`);
  if (!error.message.startsWith('Refusing') && !error.message.startsWith('Set ') && !error.message.startsWith('SEED_PASSWORD')) {
    console.error('Run it again: the script removes partial demo data before seeding.');
  }
  process.exit(1);
});

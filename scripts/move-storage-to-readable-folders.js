#!/usr/bin/env node
// Moves files uploaded before readable folders into "<Name>_<id>" folders with
// readable file names, and updates every saved path that points to them.
//
//   node scripts/move-storage-to-readable-folders.js            dry run: lists the moves, changes nothing
//   node scripts/move-storage-to-readable-folders.js --apply    moves the files and updates the paths
//   node scripts/move-storage-to-readable-folders.js --continue <plan.json>   finishes the path updates of a stopped run
//   node scripts/move-storage-to-readable-folders.js --undo <plan.json>   puts everything back
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env, so it runs against the
// project .env points to. Run migration 20261219130000_readable_storage_folders.sql
// on that project first: the new folders only pass the access rules after it.
// Every apply writes a plan file to tmp/ recording each move and each old value.
// Audit log rows keep the old paths: they record history and are not changed.

import dotenv from 'dotenv';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { ownerFolder, readableFileStem } from '../src/data/readableFileName.js';

dotenv.config({ quiet: true });

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const BARE_ID = new RegExp(`^${UUID}$`, 'i');
const LEGACY_RESUME = new RegExp(`^(${UUID})-resume\\.pdf$`, 'i');
const READABLE_FILE = /_(Resume|Photo|Logo)_\d{4}-\d{2}-\d{2}(_\d+)?\.[a-z0-9]+$/i;
const BUCKETS = ['resumes', 'profile-photos', 'company-media', 'job-attachments'];

const args = process.argv.slice(2);
const log = (...parts) => console.log(...parts);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env first.');
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false } });
const project = new URL(url).hostname.split('.')[0];

const must = (result, what) => {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
};

async function listAll(bucket, prefix = '') {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const data = must(await admin.storage.from(bucket).list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }), `List ${bucket}/${prefix}`);
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) files.push(...await listAll(bucket, path));
      else files.push({ path, createdAt: item.created_at, size: item.metadata?.size });
    }
    if (data.length < 1000) return files;
  }
}

async function selectAll(table, columns) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const data = must(await admin.from(table).select(columns).range(from, from + 999), `Read ${table}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

const extensionOf = (name) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || 'bin').toLowerCase();
const fullName = (profile) => [profile?.firstName, profile?.lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ');

/** Picks a free path: base.ext, then base_2.ext, base_3.ext … */
function freePath(taken, folder, base, extension) {
  for (let n = 1; ; n += 1) {
    const path = `${folder}/${base}${n === 1 ? '' : `_${n}`}${extension ? `.${extension}` : ''}`;
    if (!taken.has(path)) { taken.add(path); return path; }
  }
}

function planMoves(files, names) {
  const taken = new Set(Object.values(files).flat().map((file) => `${file.bucket}:${file.path}`));
  const take = (bucket) => ({ has: (path) => taken.has(`${bucket}:${path}`), add: (path) => taken.add(`${bucket}:${path}`) });
  const moves = [];
  const readableName = (file, name, label, fallback) => {
    const date = new Date(file.createdAt || Date.now());
    return READABLE_FILE.test(file.path.split('/').pop())
      ? file.path.split('/').pop().replace(/\.[^.]+$/, '')
      : readableFileStem(name, label, date, fallback);
  };

  for (const file of files.resumes) {
    const parts = file.path.split('/');
    const legacy = parts.length === 1 && file.path.match(LEGACY_RESUME);
    const id = legacy ? legacy[1] : parts.length === 3 && parts[0] === 'versions' && BARE_ID.test(parts[1]) ? parts[1] : null;
    if (!id) continue;
    const name = fullName(names.candidates.get(id.toLowerCase()));
    const folder = `versions/${ownerFolder(name, id, 'Candidate')}`;
    const base = readableName(file, name, 'Resume', 'Candidate');
    moves.push({ bucket: 'resumes', from: file.path, to: freePath(take('resumes'), folder, base, 'pdf'), ownerId: id, legacy: Boolean(legacy), size: file.size });
  }

  for (const file of files['profile-photos']) {
    const [id, ...rest] = file.path.split('/');
    if (!BARE_ID.test(id) || rest.length !== 1) continue;
    const name = fullName(names.candidates.get(id.toLowerCase()));
    const base = readableName(file, name, 'Photo', 'Candidate');
    moves.push({ bucket: 'profile-photos', from: file.path, to: freePath(take('profile-photos'), ownerFolder(name, id, 'Candidate'), base, extensionOf(file.path)) });
  }

  for (const file of files['company-media']) {
    const [id, ...rest] = file.path.split('/');
    if (!BARE_ID.test(id)) continue;
    const company = names.companies.get(id.toLowerCase());
    const gallery = rest.length === 2 && rest[0] === 'gallery';
    if (!gallery && rest.length !== 1) continue;
    const folder = ownerFolder(company, id, 'Company') + (gallery ? '/gallery' : '');
    const base = readableName(file, company, gallery ? 'Photo' : 'Logo', 'Company');
    moves.push({ bucket: 'company-media', from: file.path, to: freePath(take('company-media'), folder, base, extensionOf(file.path)) });
  }

  for (const file of files['job-attachments']) {
    const [recruiterId, jobId, fileName] = file.path.split('/');
    if (!fileName || !BARE_ID.test(recruiterId) || !BARE_ID.test(jobId)) continue;
    const original = fileName.replace(new RegExp(`^${UUID}-`, 'i'), '');
    const shortId = (fileName.match(new RegExp(`^(${UUID})-`, 'i'))?.[1] || '').replace(/-/g, '').slice(0, 8);
    const dot = original.lastIndexOf('.');
    const stem = dot > 0 ? original.slice(0, dot) : original;
    const folder = `${ownerFolder(names.companies.get(recruiterId.toLowerCase()), recruiterId, 'Company')}/${ownerFolder(names.jobs.get(jobId.toLowerCase()), jobId, 'Job')}`;
    const base = shortId ? `${stem}_${shortId}` : stem;
    moves.push({ bucket: 'job-attachments', from: file.path, to: freePath(take('job-attachments'), folder, base, dot > 0 ? original.slice(dot + 1) : '') });
  }
  return moves;
}

// Columns that store storage paths (found by searching every text column for
// stored file names on staging and production).
const COLUMNS = [
  { table: 'applications', key: 'id', columns: ['applicant_details'] },
  { table: 'candidate_profiles', key: 'id', columns: ['resume_data', 'avatar_path'] },
  { table: 'employers', key: 'id', columns: ['logo_path', 'logo_url', 'gallery_photos'] },
  { table: 'job_listing_attachments', key: 'id', columns: ['file_path'] },
];

function replacePaths(value, replacements) {
  if (value === null || value === undefined) return value;
  const asText = typeof value === 'string' ? value : JSON.stringify(value);
  let next = asText;
  for (const [from, to] of replacements) next = next.split(from).join(to);
  if (next === asText) return value;
  return typeof value === 'string' ? next : JSON.parse(next);
}

async function apply() {
  log(`Project: ${project}`);
  const files = {};
  for (const bucket of BUCKETS) files[bucket] = (await listAll(bucket)).map((file) => ({ ...file, bucket }));
  const names = {
    candidates: new Map((await selectAll('candidate_profiles', 'id, firstName, lastName')).map((row) => [row.id, row])),
    companies: new Map((await selectAll('employers', 'id, companyName')).map((row) => [row.id, row.companyName])),
    jobs: new Map((await selectAll('job_postings', 'id, title')).map((row) => [row.id, row.title])),
  };
  const moves = planMoves(files, names);
  for (const bucket of BUCKETS) {
    const mine = moves.filter((move) => move.bucket === bucket);
    log(`\n${bucket}: ${mine.length} of ${files[bucket].length} files to move`);
    mine.forEach((move) => log(`  ${move.from}\n    -> ${move.to}`));
  }
  if (!args.includes('--apply')) { log('\nDry run: nothing changed. Add --apply to move the files.'); return; }
  if (!moves.length) { log('\nNothing to move.'); return; }

  mkdirSync('tmp', { recursive: true });
  const planFile = `tmp/storage-move-${project}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const plan = { project, moves: [], rows: [] };
  const save = () => writeFileSync(planFile, JSON.stringify(plan, null, 2));

  for (const move of moves) {
    must(await admin.storage.from(move.bucket).move(move.from, move.to), `Move ${move.bucket}/${move.from}`);
    plan.moves.push(move);
    save();
  }
  log(`\nMoved ${plan.moves.length} files. Plan saved to ${planFile}`);
  await updatePaths(plan, save, planFile);
}

/** Points every saved path at the moved files. Safe to repeat: changed rows are skipped. */
async function updatePaths(plan, save, planFile) {
  // Every bucket's paths are unique strings (they contain ids), so a plain
  // replace in each column is exact. Company logos are also inside public URLs.
  const replacements = plan.moves.map((move) => [move.from, move.to]);
  for (const { table, key: keyColumn, columns } of COLUMNS) {
    const rows = await selectAll(table, [keyColumn, ...columns].join(', '));
    for (const row of rows) {
      const changes = {};
      for (const column of columns) {
        const next = replacePaths(row[column], replacements);
        if (next !== row[column]) changes[column] = next;
      }
      if (!Object.keys(changes).length) continue;
      plan.rows.push({ table, key: keyColumn, id: row[keyColumn], before: Object.fromEntries(Object.keys(changes).map((column) => [column, row[column]])) });
      save();
      must(await admin.from(table).update(changes).eq(keyColumn, row[keyColumn]), `Update ${table} ${row[keyColumn]}`);
    }
  }

  // Profiles saved before versioned uploads found their resume by its old root
  // name. Point them at the moved file so they keep the same resume.
  for (const move of plan.moves.filter((item) => item.legacy)) {
    const profile = must(await admin.from('candidate_profiles').select('id, resume_data').eq('id', move.ownerId).maybeSingle(), 'Read profile');
    if (!profile) continue;
    const data = typeof profile.resume_data === 'string' ? JSON.parse(profile.resume_data || '{}') : (profile.resume_data || {});
    if (Object.hasOwn(data, 'activeFile')) continue;
    plan.rows.push({ table: 'candidate_profiles', key: 'id', id: profile.id, before: { resume_data: profile.resume_data } });
    save();
    const next = { ...data, activeFile: { name: move.to, metadata: { size: move.size ?? null } } };
    must(await admin.from('candidate_profiles').update({ resume_data: typeof profile.resume_data === 'string' ? JSON.stringify(next) : next })
      .eq('id', profile.id), 'Set active resume');
  }
  log(`Updated ${plan.rows.length} saved paths. Plan: ${planFile}`);
}

async function undo(planFile) {
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  if (plan.project !== project) throw new Error(`The plan is for ${plan.project}, but .env points to ${project}.`);
  for (const row of [...plan.rows].reverse()) {
    must(await admin.from(row.table).update(row.before).eq(row.key, row.id), `Restore ${row.table} ${row.id}`);
  }
  for (const move of [...plan.moves].reverse()) {
    must(await admin.storage.from(move.bucket).move(move.to, move.from), `Move back ${move.bucket}/${move.to}`);
  }
  log(`Restored ${plan.rows.length} saved paths and moved ${plan.moves.length} files back.`);
}

async function continueRun(planFile) {
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  if (plan.project !== project) throw new Error(`The plan is for ${plan.project}, but .env points to ${project}.`);
  await updatePaths(plan, () => writeFileSync(planFile, JSON.stringify(plan, null, 2)), planFile);
}

const undoIndex = args.indexOf('--undo');
const continueIndex = args.indexOf('--continue');
(undoIndex >= 0 ? undo(args[undoIndex + 1]) : continueIndex >= 0 ? continueRun(args[continueIndex + 1]) : apply()).catch((error) => {
  console.error(`\nStopped: ${error.message}`);
  console.error('Files moved so far are listed in the plan file in tmp/; run --undo with it to put them back.');
  process.exit(1);
});

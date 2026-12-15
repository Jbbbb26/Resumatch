// Bulk job import from a CSV file (BR-JOB-04): the downloadable template, and
// turning rows into job forms that the normal job validation accepts.

import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, JOB_CATEGORIES, WORK_TYPES } from './jobOptions.js';
import { validateJobFields } from './validation.js';

export const MAX_IMPORT_ROWS = 100;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

// Column order in the template. `key` is the job form field.
export const JOB_IMPORT_COLUMNS = [
  { key: 'title', header: 'Job Title', required: true, width: 32, help: 'Up to 150 characters.' },
  { key: 'location', header: 'Location', required: 'unless Remote', width: 26, help: 'City or area. Required for Hybrid and On-site jobs.' },
  { key: 'work_type', header: 'Work Type', required: true, width: 14, help: `One of: ${WORK_TYPES.join(', ')}.` },
  { key: 'employment_type', header: 'Employment Type', required: true, width: 18, help: `One of: ${EMPLOYMENT_TYPES.join(', ')}.` },
  { key: 'experience_level', header: 'Experience Level', required: false, width: 18, help: `Optional. One of: ${EXPERIENCE_LEVELS.join(', ')}.` },
  { key: 'job_category', header: 'Job Category', required: false, width: 30, help: 'Optional. One of the categories listed below.' },
  { key: 'salary_min', header: 'Salary Min (PHP/month)', required: false, width: 22, help: 'Optional. Whole number, e.g. 25000.' },
  { key: 'salary_max', header: 'Salary Max (PHP/month)', required: false, width: 22, help: 'Optional. Whole number, at least the minimum.' },
  { key: 'description', header: 'Description', required: true, width: 60, help: 'Role and responsibilities. New lines become paragraphs; start a line with "- " for a bullet.' },
  { key: 'requirements', header: 'Requirements', required: true, width: 60, help: 'Minimum qualifications. Same formatting as Description.' },
  { key: 'required_skills', header: 'Required Skills', required: false, width: 30, help: 'Optional. Separate skills with commas.' },
  { key: 'preferred_skills', header: 'Preferred Skills', required: false, width: 30, help: 'Optional. Separate skills with commas, not repeating required skills.' },
];

const EXAMPLE_ROW = {
  title: 'Customer Support Specialist',
  location: 'Makati City, Metro Manila',
  work_type: 'Hybrid',
  employment_type: 'Full-time',
  experience_level: 'Entry-level',
  job_category: 'Customer Service',
  salary_min: 22000,
  salary_max: 28000,
  description: 'Answer customer questions by chat and email.\n- Resolve tickets within agreed response times\n- Escalate complex issues to the product team',
  requirements: 'At least 1 year of customer support experience.\n- Clear written English\n- Comfortable with help desk tools',
  required_skills: 'Customer Service, Zendesk',
  preferred_skills: 'Tagalog, Bisaya',
};

// Other header names accepted for a column (older templates said "Work Setup").
const HEADER_ALIASES = { 'work setup': 'work_type' };

const headerLabel = (column) => (column.required === true ? `${column.header} (required)` : column.header);
const normalizeHeader = (value) => String(value ?? '')
  .toLowerCase().replace(/\(.*?\)/g, '').replace(/[*_]/g, ' ').replace(/\s+/g, ' ').trim();

const COLUMN_BY_HEADER = new Map(JOB_IMPORT_COLUMNS.flatMap((column) => [
  [normalizeHeader(column.header), column],
  [normalizeHeader(column.key), column],
  ...Object.entries(HEADER_ALIASES).filter(([, key]) => key === column.key).map(([alias]) => [alias, column]),
]));

const matchOption = (value, options) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const simple = (item) => item.toLowerCase().replace(/[^a-z0-9&]/g, '');
  return options.find((option) => simple(option) === simple(text)) || text;
};

const escapeHtml = (value) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain spreadsheet text → the simple HTML the rich job editor stores. */
export function plainTextToJobHtml(value) {
  const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return '';
  let html = '';
  let inList = false;
  for (const line of lines) {
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${escapeHtml(bullet[1])}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${escapeHtml(line)}</p>`;
    }
  }
  return inList ? `${html}</ul>` : html;
}

const cellText = (value) => (value == null ? '' : String(value).trim());

/**
 * CSV rows (first row = headers) → [{ rowNumber, form, errors, message }].
 * `form` has the same shape as the job form, so it goes through the same save path.
 */
export function rowsToJobImports(rows) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('The file is empty. Use the template and fill in one job per row.');
  const headerIndex = rows.findIndex((row) => Array.isArray(row) && row.some((cell) => COLUMN_BY_HEADER.has(normalizeHeader(cell))));
  if (headerIndex === -1) throw new Error('No template headers were found. Download the template and keep its first row as is.');

  const columns = rows[headerIndex].map((cell) => COLUMN_BY_HEADER.get(normalizeHeader(cell)) || null);
  const missing = JOB_IMPORT_COLUMNS.filter((column) => column.required === true && !columns.includes(column));
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.map((column) => column.header).join(', ')}.`);

  const imports = [];
  rows.slice(headerIndex + 1).forEach((row, offset) => {
    const values = {};
    columns.forEach((column, index) => { if (column) values[column.key] = cellText(row?.[index]); });
    if (!Object.values(values).some(Boolean)) return; // skip blank rows

    const form = {
      title: values.title || '',
      location: values.location || '',
      work_type: matchOption(values.work_type, WORK_TYPES),
      employment_type: matchOption(values.employment_type, EMPLOYMENT_TYPES),
      experience_level: matchOption(values.experience_level, EXPERIENCE_LEVELS),
      job_category: matchOption(values.job_category, JOB_CATEGORIES),
      salary_min: (values.salary_min || '').replace(/[₱\s]|php/gi, ''),
      salary_max: (values.salary_max || '').replace(/[₱\s]|php/gi, ''),
      description: plainTextToJobHtml(values.description),
      requirements: plainTextToJobHtml(values.requirements),
      required_skills: values.required_skills || '',
      preferred_skills: values.preferred_skills || '',
    };
    const skillList = (text) => text.split(',').map((tag) => tag.trim()).filter(Boolean);
    const errors = validateJobFields({ ...form, required_skills: skillList(form.required_skills), preferred_skills: skillList(form.preferred_skills) });
    if (form.experience_level && !EXPERIENCE_LEVELS.includes(form.experience_level)) {
      errors.experience_level = `Experience level must be one of: ${EXPERIENCE_LEVELS.join(', ')}.`;
    }
    if (form.job_category && !JOB_CATEGORIES.includes(form.job_category)) {
      errors.job_category = 'Job category must be one of the categories in the template instructions.';
    }
    if (errors.work_type) errors.work_type = `Work type must be one of: ${WORK_TYPES.join(', ')}.`;
    if (errors.employment_type) errors.employment_type = `Employment type must be one of: ${EMPLOYMENT_TYPES.join(', ')}.`;
    const messages = Object.values(errors).filter(Boolean);
    imports.push({ rowNumber: headerIndex + offset + 2, form, errors, message: messages.join(' ') });
  });

  if (imports.length === 0) throw new Error('No jobs were found below the header row.');
  if (imports.length > MAX_IMPORT_ROWS) throw new Error(`A file can contain up to ${MAX_IMPORT_ROWS} jobs. This one has ${imports.length}.`);
  return imports;
}

/** CSV text → rows of cells. Handles quoted commas, quotes and line breaks (RFC 4180). */
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let closed = false; // the current cell was quoted and its closing quote was read
  const endCell = () => { row.push(cell); cell = ''; closed = false; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index += 1; }
      else { quoted = false; closed = true; }
    } else if (char === '"' && !closed && !cell.trim()) { quoted = true; cell = ''; }
    else if (char === ',') endCell();
    else if (char === '\n') endRow();
    else if (char === '\r') { if (text[index + 1] !== '\n') endRow(); }
    else if (!closed) cell += char;
    else if (char.trim()) throw new Error(`Row ${rows.length + 1} has text after a closing quote. Put double quotes around the whole cell and write "" for a quote inside it.`);
  }
  if (quoted) throw new Error(`Row ${rows.length + 1} has an opening quote that is never closed.`);
  if (cell || closed || row.length) endRow();
  return rows;
}

// "CSV UTF-8" and Google Sheets files are UTF-8; Excel's plain "CSV" is Windows-1252.
export function decodeCsv(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

/** Reads an uploaded .csv file. Other file types, Excel workbooks included, are refused. */
export async function readJobImportFile(file) {
  if (!/\.csv$/i.test(file?.name || '')) throw new Error('Choose a .csv file. In Excel or Google Sheets, use File → Save as / Download → CSV.');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('The file is larger than 5 MB.');
  return rowsToJobImports(parseCsv(decodeCsv(await file.arrayBuffer())));
}

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The CSV template: the header row and one example job. */
export const jobImportCsvTemplate = () => [
  JOB_IMPORT_COLUMNS.map(headerLabel),
  JOB_IMPORT_COLUMNS.map((column) => EXAMPLE_ROW[column.key]),
].map((row) => row.map(csvCell).join(',')).join('\r\n');

export function downloadJobImportCsvTemplate() {
  // The byte-order mark makes Excel open the file as UTF-8.
  const url = URL.createObjectURL(new Blob(['\uFEFF', jobImportCsvTemplate()], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'resumatch-job-import-template.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

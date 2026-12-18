// Readable storage paths, e.g. Juan-Dela-Cruz_<user id>/Juan-Dela-Cruz_Resume_2026-12-13.pdf.
// Folders start with the person's or company's name, so a file can be found by name in the
// dashboard, and end with the owner's id: storage access rules read only that id.

/** "José Peña" → "Jose-Pena"; empty or unusable → fallback. */
export function safeNamePart(value, fallback = 'File') {
  return String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/).filter(Boolean).join('-').slice(0, 60).replace(/-+$/, '') || fallback;
}

const OWNER_ID = /_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** "Juan Dela Cruz" + id → "Juan-Dela-Cruz_<id>". */
export const ownerFolder = (name, id, fallback = 'File') => `${safeNamePart(name, fallback)}_${id}`;

/** The id a folder belongs to: "<Name>_<id>", or a bare "<id>" for older files. */
export const folderOwnerId = (segment) => {
  const value = String(segment || '');
  return (value.match(OWNER_ID)?.[1] || value).toLowerCase();
};

/** "<Name>_<Label>_<YYYY-MM-DD>" with the date in Philippine time. */
export function readableFileStem(name, label, now = new Date(), fallback = 'File') {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
  return `${safeNamePart(name, fallback)}_${safeNamePart(label, 'File')}_${day}`;
}

const alreadyExists = (error) => String(error?.statusCode ?? error?.status ?? '') === '409'
  || /already exists|duplicate/i.test(error?.message || '');

/**
 * Uploads without ever overwriting: tries <folder>/<stem>.<ext>, then _2, _3 …
 * Returns { path, error }.
 */
export async function uploadWithReadableName(bucket, { folder, name, label, extension, fallback, now = new Date() }, body, options = {}) {
  const base = `${String(folder).replace(/\/+$/, '')}/${readableFileStem(name, label, now, fallback)}`;
  const uploadOptions = { ...options, upsert: false };
  for (let attempt = 1; attempt <= 21; attempt += 1) {
    const suffix = attempt === 1 ? '' : attempt <= 20 ? `_${attempt}` : `_${Date.now().toString(36)}`;
    const path = `${base}${suffix}.${extension}`;
    const { error } = await bucket.upload(path, body, uploadOptions);
    if (!error) return { path, error: null };
    if (!alreadyExists(error)) return { path: null, error };
  }
  return { path: null, error: new Error('Could not find a free file name. Please try again.') };
}

import { resumeStoragePath } from './resumeAccess.js';
import { folderOwnerId, ownerFolder, readableFileStem, uploadWithReadableName } from './readableFileName.js';

/** versions/Juan-Dela-Cruz_<user id>/ */
export const resumeVersionFolder = (userId, fullName) => `versions/${ownerFolder(fullName, userId, 'Candidate')}/`;

/** True for versions/<Name>_<id>/<file> (or the older versions/<id>/<file>) owned by userId. */
export const isOwnResumeVersion = (path, userId) => {
  if (typeof path !== 'string') return false;
  const parts = path.split('/');
  return parts.length === 3 && parts[0] === 'versions' && Boolean(parts[2])
    && folderOwnerId(parts[1]) === String(userId).toLowerCase();
};

export const resumeNameStem = (fullName, now = new Date()) => readableFileStem(fullName, 'Resume', now, 'Candidate');

/** Uploads a new, never-overwritten resume version named after the person. Returns { path, error }. */
export const uploadResumeVersion = (bucket, userId, fullName, body, { now = new Date() } = {}) => uploadWithReadableName(
  bucket, { folder: resumeVersionFolder(userId, fullName), name: fullName, label: 'Resume', extension: 'pdf', fallback: 'Candidate', now },
  body, { contentType: 'application/pdf' });

export const profileFullName = (profile) =>
  [profile?.firstName, profile?.lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ');

export async function resolveActiveResume(client, userId, profile) {
  if (!profile) return { file: null, error: null };
  const bucket = client.storage.from('resumes');
  if (Object.hasOwn(profile.resume_data || {}, 'activeFile')) {
    const file = profile.resume_data.activeFile;
    return { file: isOwnResumeVersion(file?.name, userId) ? file : null, error: null };
  }
  const prefix = userId + '-resume.';
  const { data, error } = await bucket.list('', { search: prefix });
  if (error) return { file: null, error };
  const file = (data || []).filter((item) => item.name?.startsWith(prefix))
    .sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))[0];
  const savedPath = resumeStoragePath(profile.resumeFileUrl || profile.resume_file_url);
  return { file: file || (savedPath?.startsWith(prefix) ? { name: savedPath } : null), error: null };
}

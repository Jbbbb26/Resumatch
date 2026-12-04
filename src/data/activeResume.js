import { resumeStoragePath } from './resumeAccess.js';

export const resumeVersionPrefix = (userId) => 'versions/' + userId + '/';

export async function resolveActiveResume(client, userId, profile) {
  if (!profile) return { file: null, error: null };
  const bucket = client.storage.from('resumes');
  if (Object.hasOwn(profile.resume_data || {}, 'activeFile')) {
    const file = profile.resume_data.activeFile;
    return { file: typeof file?.name === 'string' && file.name.startsWith(resumeVersionPrefix(userId)) ? file : null, error: null };
  }
  const prefix = userId + '-resume.';
  const { data, error } = await bucket.list('', { search: prefix });
  if (error) return { file: null, error };
  const file = (data || []).filter((item) => item.name?.startsWith(prefix))
    .sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))[0];
  const savedPath = resumeStoragePath(profile.resumeFileUrl || profile.resume_file_url);
  return { file: file || (savedPath?.startsWith(prefix) ? { name: savedPath } : null), error: null };
}

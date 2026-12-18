import { supabase } from '../../../supabaseClient.js';
import { validateImage } from './companyMedia.js';
import { ownerFolder, uploadWithReadableName } from '../readableFileName.js';

// Applicant photos: private "profile-photos" bucket, under <Name>_<user id>/...
const BUCKET = 'profile-photos';
const MAX_BYTES = 2 * 1024 * 1024;
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const PROFILE_PHOTO_ACCEPT = Object.keys(EXTENSIONS).join(',');

async function removeFile(path) {
  if (!path) return;
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) console.warn('Could not delete old profile photo:', error.message);
}

async function savePath(userId, path) {
  const { data, error } = await supabase.from('candidate_profiles')
    .update({ avatar_path: path }).eq('id', userId).select('id').maybeSingle();
  if (error || !data) throw new Error(`Could not save your photo: ${error?.message || 'your profile was not found.'}`);
}

/** Uploads a photo and makes it the profile photo. Returns its storage path. */
export async function uploadProfilePhoto(userId, file, previousPath, fullName = '') {
  if (file && !EXTENSIONS[file.type]) throw new Error(`"${file.name}" isn't a JPG, PNG or WebP image.`);
  const problem = validateImage(file, MAX_BYTES);
  if (problem) throw new Error(problem);
  // Named after the person, e.g. Juan-Dela-Cruz_<user id>/Juan-Dela-Cruz_Photo_2026-12-13.jpg.
  const { path, error } = await uploadWithReadableName(supabase.storage.from(BUCKET), {
    folder: ownerFolder(fullName, userId, 'Candidate'), name: fullName, label: 'Photo', extension: EXTENSIONS[file.type], fallback: 'Candidate',
  }, file, { contentType: file.type });
  if (error) throw new Error(`Could not upload your photo: ${error.message}`);
  try {
    await savePath(userId, path);
  } catch (saveError) {
    await removeFile(path);
    throw saveError;
  }
  await removeFile(previousPath);
  return path;
}

export async function removeProfilePhoto(userId, path) {
  await savePath(userId, null);
  await removeFile(path);
}

/** A temporary link to a private photo, or '' when it cannot be shown. */
export async function profilePhotoUrl(path) {
  if (!path) return '';
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return error ? '' : data.signedUrl;
}

const storageUrlPath = /\/storage\/v1\/object\/(?:public|authenticated|sign)\/resumes\/(.+)$/;

/** Resolve old stored public URLs to a private bucket path before signing. */
export function resumeStoragePath(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const source = value.trim();
  if (!/^https?:\/\//i.test(source)) return source.replace(/^\/+/, '');
  try {
    const path = new URL(source).pathname.match(storageUrlPath)?.[1];
    return path ? decodeURIComponent(path) : null;
  } catch {
    return null;
  }
}

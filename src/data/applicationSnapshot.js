import { createApplicationForm } from './applicationForm.js';
import { cleanPersonName, validateEmail, validateLocation, validateName, validatePhone, validateWebUrl } from './validation.js';

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

export function buildApplicationSnapshot(profile, authUser, resumeFile) {
  const resumeData = profile?.resume_data && typeof profile.resume_data === 'object'
    ? profile.resume_data : {};
  const populatedProfile = {
    ...profile,
    email: authUser?.email || profile?.email || '',
    // The parsed resume may have skills even if the top-level skills column is empty.
    skills: Array.isArray(resumeData.skills) ? resumeData.skills : (profile?.skills || []),
    education: Array.isArray(resumeData.education) ? resumeData.education : (profile?.education || []),
  };
  const base = createApplicationForm(populatedProfile);
  // Google names can arrive as "Last, First"; the browser and server clean them the same way.
  const fullName = cleanPersonName(base.fullName) || cleanPersonName(authUser?.user_metadata?.full_name || authUser?.user_metadata?.name);
  const education = Array.isArray(base.education) ? base.education.filter((entry) =>
    hasText(String(entry.degreeLevel || '')) || hasText(String(entry.fieldOfStudy || '')) || hasText(String(entry.school || ''))
  ) : [];

  return {
    ...base,
    fullName,
    headline: resumeData.headline || '',
    links: resumeData.links || {},
    // The generic application form limits editable skill chips to 15. The
    // submitted profile snapshot must keep every extracted skill.
    skills: (Array.isArray(resumeData.skills) ? resumeData.skills : (profile?.skills || []))
      .map((skill) => typeof skill === 'string' ? skill : skill?.name)
      .filter((skill) => typeof skill === 'string' && skill.trim())
      .map((skill) => skill.trim()),
    education,
    languages: (base.languages || []).filter((entry) => hasText(String(entry.language || ''))),
    qualifications: (base.qualifications || []).filter((entry) => hasText(String(entry.name || ''))),
    // Preserve all parsed experience in the saved applicant_details JSON snapshot.
    experience: Array.isArray(resumeData.experience) ? resumeData.experience
      : (Array.isArray(profile?.experience) ? profile.experience : []),
    // The server resolves this reference to an immutable PDF when submitting.
    resumeBucket: resumeFile ? 'resumes' : null,
    resumeFilePath: resumeFile?.name || null,
    resumeFileName: resumeFile ? (resumeData.originalFileName || resumeFile.name || null) : null,
    resumeFileUrl: resumeFile?.existingUrl || null,
  };
}

export function getMissingInformation(details) {
  const missing = [];
  if (validateName(details.fullName)) missing.push('Full name');
  if (validateEmail(details.email)) missing.push('Valid email');
  if (validatePhone(details.phone)) missing.push('Valid phone number');
  if (validateLocation(details.location, 'Location')) missing.push('Location');
  if (validateWebUrl(details.profileUrl, 'Portfolio URL')) missing.push('Valid portfolio URL');
  if (!details.resumeFilePath && !details.resumeFileUrl) missing.push('Uploaded resume');
  if (!details.education?.some((entry) => hasText(String(entry.school || '')) &&
    (hasText(String(entry.degreeLevel || '')) || hasText(String(entry.fieldOfStudy || ''))))) {
    missing.push('Education');
  }
  if (!details.skills?.length) missing.push('Skills');
  return missing;
}

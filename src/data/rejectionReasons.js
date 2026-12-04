export const REJECTION_REASONS = Object.freeze([
  { value: 'qualifications', label: 'Qualifications do not meet this role' },
  { value: 'experience', label: 'Experience does not meet this role' },
  { value: 'position_filled', label: 'Position has been filled' },
  { value: 'application_incomplete', label: 'Application is incomplete' },
  { value: 'other', label: 'Other reason' },
]);

export const isRejectionReason = (value) => REJECTION_REASONS.some((reason) => reason.value === value);

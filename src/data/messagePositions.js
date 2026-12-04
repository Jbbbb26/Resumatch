/** Summarize recruiter positions using application IDs, not job titles. */
export function buildPositionSummaries(jobs, applications, conversations) {
  const applicationToJob = new Map(applications.map((application) => [application.id, application.job_id]));
  const applicantCounts = new Map();
  const unreadCounts = new Map();

  for (const application of applications) {
    applicantCounts.set(application.job_id, (applicantCounts.get(application.job_id) || 0) + 1);
  }
  for (const conversation of conversations) {
    const jobId = applicationToJob.get(conversation.application_id);
    if (jobId) unreadCounts.set(jobId, (unreadCounts.get(jobId) || 0) + Number(conversation.unread_count || 0));
  }

  return jobs.map((job) => ({
    ...job,
    applicantCount: applicantCounts.get(job.id) || 0,
    unreadCount: unreadCounts.get(job.id) || 0,
  }));
}

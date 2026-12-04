import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPositionSummaries } from '../src/data/messagePositions.js';

test('counts applicants and unread messages by job ID, including positions with the same title', () => {
  const jobs = [{ id: 'job-a', title: 'Developer' }, { id: 'job-b', title: 'Developer' }, { id: 'job-c', title: 'Designer' }];
  const applications = [
    { id: 'app-1', job_id: 'job-a' },
    { id: 'app-2', job_id: 'job-a' },
    { id: 'app-3', job_id: 'job-b' },
  ];
  const conversations = [
    { application_id: 'app-1', unread_count: 2 },
    { application_id: 'app-2', unread_count: 1 },
    { application_id: 'app-3', unread_count: 4 },
    { application_id: 'unknown', unread_count: 7 },
  ];

  const result = buildPositionSummaries(jobs, applications, conversations);

  assert.deepEqual(result.map(({ applicantCount, unreadCount }) => [applicantCount, unreadCount]), [[2, 3], [1, 4], [0, 0]]);
});

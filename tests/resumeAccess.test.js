import test from 'node:test';
import assert from 'node:assert/strict';
import { resumeStoragePath } from '../src/data/resumeAccess.js';

test('stored resume paths and legacy Supabase links resolve to a private bucket path', () => {
  assert.equal(resumeStoragePath('user-resume.pdf'), 'user-resume.pdf');
  assert.equal(resumeStoragePath('https://example.supabase.co/storage/v1/object/public/resumes/user-resume.pdf'), 'user-resume.pdf');
  assert.equal(resumeStoragePath('https://example.com/unrelated.pdf'), null);
});

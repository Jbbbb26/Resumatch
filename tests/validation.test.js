import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAddress, validateEmail, validateExperience, validateJobFields, validateLocation, validateName,
  validatePassword, validatePhone, validateSalary, validateWebUrl, validateYear } from '../src/data/validation.js';
import { availableNextStages, stageTransitionError, terminalMessageStatus } from '../src/data/pipelineStages.js';
import { profileValidation, validateWorkDate } from '../src/data/profileValidation.js';

test('password, identity, address, phone, and URL rules reject malformed values', () => {
  assert.equal(validatePassword('Password1'), '');
  assert.ok(validatePassword('password1'));
  assert.ok(validatePassword('PASSWORD1'));
  assert.ok(validatePassword('Password'));
  assert.ok(validateName('   '));
  assert.ok(validateEmail('a@localhost'));
  assert.ok(validatePhone('+63 ABC 123'));
  assert.equal(validatePhone('+63 917-123-4567'), '');
  assert.ok(validateAddress('   '));
  assert.equal(validateAddress('123 Main St., Manila'), '');
  assert.ok(validateAddress('x'));
  assert.ok(validateAddress('12345678'));
  assert.equal(validateLocation('Manila'), '');
  assert.ok(validateLocation('123'));
  assert.ok(validateLocation('aaa@bbb'));
  assert.ok(validateWebUrl('example.com'));
  assert.ok(validateWebUrl('javascript://example.com'));
  assert.ok(validateWebUrl('https://localhost'));
  assert.equal(validateWebUrl('https://example.com/portfolio'), '');
});

test('numeric and job fields reject negative, malformed, and incomplete values', () => {
  assert.ok(validateSalary('-100'));
  assert.ok(validateSalary('1e3'));
  assert.equal(validateSalary('25,000'), '');
  assert.ok(validateExperience('-1'));
  assert.ok(validateYear('20xx'));
  const errors = validateJobFields({ title: ' ', work_type: 'On-site', employment_type: 'Full-time',
    location: '', description: '', requirements: '', salary_min: '-1', salary_max: '' });
  assert.ok(errors.title && errors.location && errors.description && errors.requirements && errors.salary_min);
});

test('candidate profile editing blocks incomplete experience and education entries', () => {
  const links = { portfolio: 'https://example.com', linkedin: '', facebook: '', github: '' };
  const errors = profileValidation('0917 123 4567', 'Manila', links,
    [{ title: '  ', company: 'Acme', responsibilities: [] }],
    [{ degree: 'BS Computer Science', school: '   ', year: '2020-2024' }], ['React']);
  assert.ok(errors.experience_0_title);
  assert.ok(errors.education_0_school);
  assert.equal(errors.portfolio, '');
  const valid = profileValidation('', '', links,
    [{ title: 'Engineer', company: 'Acme', responsibilities: ['Built tools'] }],
    [{ degree: 'BS Computer Science', school: 'University', year: '2020-2024' }], ['React']);
  assert.ok(Object.values(valid).every((error) => !error));
});

test('work experience dates reject letters, invalid months, and reversed ranges', () => {
  assert.equal(validateWorkDate('2024', 'Start date'), '');
  assert.equal(validateWorkDate('2024-06', 'Start date'), '');
  assert.ok(validateWorkDate('abcd', 'Start date'));
  assert.ok(validateWorkDate('2024-13', 'Start date'));
  const links = { portfolio: '', linkedin: '', facebook: '', github: '' };
  const errors = profileValidation('', '', links,
    [{ title: 'Engineer', company: 'Acme', startDate: '2025-06', endDate: '2024-12' }], [], []);
  assert.match(errors.experience_0_endDate, /after the start date/);
  const sameYear = profileValidation('', '', links,
    [{ title: 'Engineer', company: 'Acme', startDate: '2024-06', endDate: '2024' }], [], []);
  assert.equal(sameYear.experience_0_endDate, '');
  const invalid = profileValidation('', '', links,
    [{ title: 'Engineer', company: 'Acme', startDate: 'abc', endDate: '2024' }], [], []);
  assert.ok(invalid.experience_0_startDate);
});

test('pipeline permits forward moves and rejection, but closes hired and rejected applications', () => {
  assert.equal(stageTransitionError('applied', 'screening', 'Applied'), null);
  assert.equal(stageTransitionError('screening', 'offer', 'Screening'), null);
  assert.equal(stageTransitionError('screening', 'rejected', 'Screening'), null);
  assert.match(stageTransitionError('interview', 'applied', 'Interview'), /only move forward/);
  assert.match(stageTransitionError('hired', 'rejected', 'Hired'), /closed/);
  assert.match(stageTransitionError('rejected', 'screening', 'Rejected'), /closed/);
  assert.match(stageTransitionError('applied', 'screening', 'Rejected'), /closed/);
  assert.deepEqual(availableNextStages({ stage: 'hired', status: 'Hired' }), []);
  assert.deepEqual(availableNextStages({ stage: 'applied', status: 'Rejected' }), []);
  assert.equal(terminalMessageStatus({ status: 'Withdrawn' }), 'Withdrawn');
  assert.equal(terminalMessageStatus({ stage: 'rejected' }), 'Rejected');
  assert.equal(terminalMessageStatus({ status: 'Hired' }), 'Hired');
});

test('education accepts imported year ranges and rejects reversed ranges and arbitrary text', () => {
  for (const year of ['2023', '2019–2024', '2023-Present']) {
    const result = profileValidation('', '', {}, [], [{ degree: 'BS', school: 'State University', year }], []);
    assert.equal(result.education_0_year, undefined);
  }
  for (const year of ['2024–2019', 'soon', '3020', '2019?2024']) {
    const result = profileValidation('', '', {}, [], [{ degree: 'BS', school: 'State University', year }], []);
    assert.ok(result.education_0_year);
  }
});

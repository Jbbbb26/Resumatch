# Resume parser test fixture

This is fictional test data. It is not a real applicant or open job.

1. Create a recruiter job using the fields in `job-posting.json`.
2. Upload `../pdf/parser-test-resume.pdf` to a test candidate profile.
3. Compare the resulting experience, education, skills, phone, and location with `expected-resume-fields.json`.

The parser may vary the wording and order of skills and responsibilities. The names, dates, phone, and location should match the source document. The job posting exercises the separate job embedding and matching flow; it is not an input to the resume parser.

## Verification result

On December 4, 2026, the PDF passed the app's PDF checks and was parsed with the configured Gemini models through `createParseResumeHandler` using a mock database. The result is saved in `parser-result.json`. All expected contact fields, nine skills, two work experiences, and one education entry matched; the resume embedding contained 3,072 values. The four existing resume parser tests also passed. No test applicant or job was added to Supabase.

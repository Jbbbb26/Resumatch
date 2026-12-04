# Controlled match fixture

This fictional job and resume are for testing ResuMatch's parser and scoring formula. They are deliberately written with matching duties and skills; a high test score is not a hiring assessment.

Files:

- `full-match-job.json` — fields for a test recruiter job.
- `../pdf/full-match-test-resume.pdf` — PDF for a test candidate profile.
- `full-match-result.json` — current mixed-case local result.
- `full-match-uppercase-result.json` — current all-uppercase local result.

On December 4, 2026, the PDF was read by the configured Gemini parser and compared against the job using the app's Gemini embeddings and `scoreAnalysis`. Before case normalization, the result was **100%**, with **100% requirement coverage**, **0.914 whole-resume cosine similarity**, and all **3 requirements covered**. That initial run used a mock database and did not create live records.

The job was later entered through the recruiter editor, which stored HTML and used a shorter title. Its first live result was 93%. The fictional test posting was then updated to the exact fixture title and re-embedded from visible text; its saved live analysis showed 100% under the earlier scoring inputs.

The local code now normalizes casing before every embedding request. Controlled runs with the mixed-case and uppercase resumes both scored **98%**, with identical component similarities. This changes the embedding geometry, so it does not preserve the earlier 100% fixture score. The live backend and stored vectors must be updated before the live app reflects that behavior.

To try the pair in the app, create the test job with the JSON fields and upload the PDF to a test candidate account. Preserve the description's line breaks and wording. The recruiter editor may reformat pasted text, and model output can vary, so the displayed score may differ from the recorded local result.

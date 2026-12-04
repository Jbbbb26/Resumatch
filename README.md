# ResuMatch

AI-assisted job matching: candidates upload a resume and get per-requirement match scores;
recruiters post jobs, review applicants and move them through a hiring pipeline.

## Project layout

```
index.html                 App entry page
assets/                    App icon
src/
  App.jsx, main.jsx, index.css
  presentation/
    pages/                 Full pages: Login, Signup, CandidateDashboard, RecruiterDashboard,
                           JobDetailsPage, CompanyProfilePage, PipelinePage, MessagesPage,
                           LocationAnalyticsPage, LegalPage
    components/            Reusable UI: modals, TopHeader, NotificationBell, ShareButton,
                           GuestHeader, SignInPrompt, LocationHeatmap, ...
      pipeline/            Pipeline board, columns, cards, drawer and dialogs
  hooks/                   Data hooks: useJobs, useApplyToJob, usePipeline, useMessages,
                           useNotifications, useApplicantLocations, ...
  data/                    Shared constants and data: jobOptions, pipelineStages,
                           applicationForm, jobAttachments, phLocations
    services/              Supabase / API helpers and logic: authService, apiClient,
                           matchScoring, jobText, companyMedia, publicData, returnPath
supabaseClient.js          Supabase client for the browser
server.js                  Express API (deployed to Railway)
matchAnalysis.js           Per-requirement match scoring (Gemini embeddings)
loginLimiter.js            Sign-in attempt limits
resumeParser.js            Resume reading with Gemini
supabase/                  Migrations, Edge Functions and setup guide (supabase/README.md)
scripts/                   One-off maintenance scripts
tests/                     Node tests (npm test)
```

The server imports `src/data/jobOptions.js`, so the job options stay the same in the
browser and the API.

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | API on :3000 and Vite on :5173 (calls to `/api` are proxied) |
| `npm run build` | Production frontend build into `dist/` |
| `npm start` | Start the API (`node server.js`) |
| `npm test` | Run the tests |

Environment variables: copy `.env.example` to `.env` (one file at the repo root for both
the frontend and the API). Supabase setup: see `supabase/README.md`.

## BRD alignment decisions

The source is `RESUMATCH DOCUMENTS  (8).pdf` (AI Matching pp. 40–42; Profile pp. 26–27; Company pp. 56–58). This section records how conflicting requirements are interpreted for this release.

| Area | Decision |
|---|---|
| Match score, BR-AIMATCH-01 | `round(100 × (0.85 × weighted requirement coverage + 0.15 × raw whole-resume/job cosine similarity))`. The BRD example of full coverage and 0.60 similarity is 94. Prose requirements use vector evidence thresholds and explicit degree checks; short named skills require literal resume evidence so a related vector alone cannot claim a missing technology. The score is a match aid, not a qualification probability or an automatic rejection rule. |
| Profile, BR-PROF-03/04 | One active PDF can be replaced or removed. Earlier PDFs referenced by submitted applications remain intact. The detailed Profile scope excludes a public visibility toggle and multi-slot resume selection; revise the conflicting high-level rows in the BRD. |
| Authentication | The app uses Supabase Auth and six-digit email OTP. The BRD's bcrypt/Argon2id, verification-link/OTP, and HTTP-only-cookie/browser-session alternatives need one agreed SPA architecture. |
| Company URL | `/companies/:id` is the canonical route in this release. Revise the isolated `/company/[slug]` acceptance example in the BRD. |

Candidates can correct parsed experience, education, skills, headline, and summary. The profile editor keeps an unsaved draft in tab session storage every 30 seconds and clears it on successful save or resume replacement. Recruiters can add required and preferred skill tags; these feed match evidence and are shown to candidates. The applicant view labels its exact-name skill comparison separately from vector-based requirement analysis. A database trigger queues job edits in the same transaction; the API worker leases, retries, and resumes unfinished recomputation after a restart. A candidate request also refreshes a changed cache entry. Submitted application scores remain the scores calculated at application time, alongside immutable resume references; the current analysis is shown separately.

### Acceptance evidence and remaining validation

- Automated test: 100% requirement coverage and 0.60 whole-vector similarity yields 94 (`tests/matchAnalysis.test.js`).
- Automated tests cover invalid resume extraction, immutable active PDF handling, manual edits refreshing embeddings, skill tags, and job edit recomputation. Run `npm test` and `npm run build`.
- The job skill tag and durable refresh queue migrations (`supabase/migrations/20261204180200_job_skill_tags.sql` and `supabase/migrations/20261204180300_durable_match_refresh.sql`) were applied and verified on both the CLI-linked Resumatch project and StagingResumatch, which the local `.env` uses. The CLI link and `.env` target differ: always check the target project before applying a migration or deploying the API. Application code has not been deployed.
- The reviewed-application and job-publishing migrations (`supabase/migrations/20261204180000_reviewed_applications.sql` and `supabase/migrations/20261204180100_publish_and_validate.sql`) are now applied and their key RPC, permissions, column, and trigger verified on StagingResumatch. This verifies schema availability, not an end-to-end application or publish transaction. The applicant heatmap now requests only the profile location needed for grouping.
- The minimum match and unmet-requirement filters now page through the candidate's stored analyses in the database. Apply `supabase/migrations/20261204180700_scored_job_search.sql` to the intended project before testing them; this migration has not been verified on staging. When either AI filter is set, jobs without a current stored analysis are omitted. The recruiter skill groups use the analysis and applicant skills saved when Quick Apply was submitted.
- Run `node scripts/evaluate-match-deciles.js` to check all 11 synthetic requirement-coverage levels with the production embedding model. Run `node scripts/resume-acceptance.js <labeled-manifest.json>` for parser precision, recall, and separate parse/embedding timings. Add `--enforce` only with at least 30 labeled valid PDFs. The example manifest has fictional standard and two-column resumes plus a corrupt PDF; regenerate the latter two with `scripts/generate-resume-acceptance-fixtures.py`. A live run extracted every labeled field from both valid PDFs (micro precision and recall 1.00) and rejected the corrupt file. Parsing plus resume embedding took 6.10 seconds for the standard PDF and 4.67 seconds for the two-column PDF. Earlier standard PDF runs took 5.3 and 31.6 seconds. These few synthetic samples cannot establish the BRD's 90% precision target.
- NFRAIMATCH02 requires **parsing and matching together** in under five seconds. The local checker measures only PDF inspection, Gemini parsing, and resume embedding, so its result is a lower bound. The 6.10-second standard run already exceeds the target before matching, upload, database, or HTTP time. Full end-to-end staging measurements and a product decision on this latency target are required before sign-off. NFRAIMATCH03 (1,000 application matches/minute) also needs a representative staging load test; the queue and worker are durable but do not prove throughput.
- Staging acceptance still needs real uploads of standard, two-column, and corrupt PDFs, with saved fields checked against the source and the database result. Scanned PDFs are explicitly outside the detailed AI Matching scope; test one to confirm the error/UX path, without counting it toward standard text PDF precision.

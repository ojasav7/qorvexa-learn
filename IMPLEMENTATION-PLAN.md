# Build record — LMS end-to-end plan v2

This file records what was actually built and what was actually executed in this session. A box is `[x]` only when the named command or test passed here. Everything not runnable without credentials, a Postgres server or a browser is listed as unverified instead of claimed.

## Environment

- Windows 11, Git Bash, Node v24.16.0, npm 11.13.0.
- Docker CLI 29.5.3 present; **Docker daemon not running** → no Postgres container possible.
- No `pnpm`; npm used throughout.
- No Cloudinary / Stripe / Resend / OAuth credentials available.
- No browser automation (Playwright) or axe installed.

## Phase 0 — Scaffold

- [x] New Next.js App Router app with its own `package.json`, TypeScript strict (+ `noUncheckedIndexedAccess`), Tailwind v4, Prisma, Vitest. `npm run build` passed.
- [x] `.env` / `.env.example` with SQLite `DATABASE_URL`, `SESSION_SECRET`, `APP_ORIGIN`, feature flags and provider placeholders.
- [x] Isolated test database: `scripts/prepare-test-db.mjs` pushes the schema to `tests/.tmp/test.db`; Vitest `globalSetup` runs it. Demo DB (`prisma/dev.db`) is never wiped by tests.
- [x] Demo seed (`prisma/seed.ts`): org, owner, instructor, TA, two learners, paid + free course, drip-capable curriculum, quiz with 2 question types, attempt submitted through the real timer/grader, completed enrollment and certificate, cohort, announcement.
  Evidence: `npm run db:push` + `npm run seed` exit 0; follow-up query shows `mia@demo.test` at 100% with certificate expiring 2028-11-27.
- [ ] Docker Postgres for tests — **not done**, daemon unavailable. SQLite used; see deviation.
- [ ] CI workflow — not added.

## Phase 1 — Identity, tenancy, RBAC, audit

- [x] Organizations, users, roles (`owner/admin/instructor/ta/learner`), scrypt password hashing, opaque session tokens stored only as HMAC-SHA256 hashes, expiry, revocation.
- [x] Deny-by-default permission table and course-ownership checks (`src/lib/domain/access.ts`), used by every service.
- [x] Audit log written on auth, course, lesson, enrollment, progress, import, announcement and certificate events.
- [x] Cross-tenant and role tests in `tests/integration/security.test.ts` (part of the 102 passing tests).
- [ ] Magic link, OAuth, MFA, device management, verification email, password reset — **not implemented** (no provider credentials; Better Auth not installed).

## Phase 2 — Authoring, catalog, media

- [x] Course draft → published → archived; publish creates an immutable `CourseVersion` snapshot and bumps the version; empty courses cannot publish.
- [x] Sections and lessons with ordering, eight lesson types (text, video, audio, PDF, embed, quiz, assignment, live), free preview, drip release (`releaseAfterDays`).
- [x] Public catalog with search, course detail page, curriculum preview; unpublished courses return 404 publicly.
- [x] Embed links restricted to public http(s) addresses; loopback/RFC1918/link-local/IPv6 ULA rejected (unit-tested `isPublicHttpUrl`).
- [ ] Signed direct-to-Cloudinary uploads, HLS transcode, caption pipeline — **adapter seam only**, no live calls.
- [ ] Drag-and-drop reordering — ordering exists in the data model and forms; no drag UI.
- [ ] Prerequisites, bundles, learning paths, tags — not implemented.

## Phase 3 — Delivery, progress, notes

- [x] Self enrollment (free) and payment-gated paid enrollment; CSV and cohort enrollment; refund/expiry gate access.
- [x] Course player with syllabus, locked/drip state, resume, weighted progress (monotonic, duration-weighted), lesson completion rules (view ≥90% for video, manual for text, pass for quiz), course completion status.
- [x] Bookmarks, private per-lesson notes, per-lesson discussion, certificate link.
- [x] Progress cannot be forged: completion is decided from stored evidence (`watchedPercent`, manual flag, or a passed attempt) and enrollment is required.
- [ ] Coupons and enrollment windows — schema exists for coupons; no purchase UI.

## Phase 4 — Assessment and gradebook

- [x] Eight question types, per-question points, partial credit, negative marking option, pass threshold, attempt cap, deterministic per-attempt shuffle, answer keys withheld pre-submit.
- [x] Server-authoritative deadline with 30-second grace; expired attempts are rejected; submit is idempotent; essay/file answers flagged for manual grading.
- [x] Integrity signal (blur count, multi-session anomaly) stored with the attempt; mastery and FSRS review cards updated after grading.
- [x] Learner quiz page, timed attempt form, result page with per-question corrections.
- [x] Integration tests cover timer expiry, leaked-answer prevention, attempt limits and grading.
- [x] Assignments end to end: instructor editor with due date, learner submission (text + https link), graded submissions locked, late penalty applied once, gradebook row written, lesson completion granted to the learner, submission list with per-student grading. Integration tests in `tests/integration/assignments.test.ts`.
- [x] Weighted category gradebook + transcript page: per-course weights (assignments/quizzes, must total 100), renormalised over categories that have graded work, itemized entries, accessible from the dashboard.
- [x] Attempt draft autosave every 3 seconds in the browser (local only) with restore after reload and a visible save status.
- [ ] Feedback release windows, question pools UI, multi-criterion rubric grid — not implemented.

## Phase 5 — Certificates, reporting, exports

- [x] Certificate issuance on 100% completion with immutable eligibility snapshot, 128-bit verification code, expiry from completion using course validity, revocation, public `/verify/[code]` page.
- [x] CSV report per course (`/api/reports/[courseId]/csv`) using the same rows as the dashboard; admin course stats (enrollment, completion, average progress, revenue, certificates).
- [x] GDPR export (`/api/me/export`) and self-service erasure guarded by password and last-owner protection.
- [x] PDF certificate rendering from the immutable snapshot, dependency-free, served at `/api/certificates/[code]/pdf`, unit-tested for escaping and xref offsets.
- [ ] Certificate template designer and renewal reminders — not implemented.

## Phase 6 — Communication, cohorts, outbox

- [x] Announcements create one outbox row per active learner; lesson discussion; in-app notifications model.
- [x] Transactional outbox with retry, exponential backoff, dead-letter status, authenticated cron endpoint (`CRON_SECRET`, constant-time compare).
- [x] Cohorts with seat limits, membership, and automatic enrollment.
- [ ] Real email delivery (Resend) — stub adapter; no messages sent.
- [ ] SSE notifications, due-date reminders, peer review, study groups, leaderboards — not implemented.

## Phase 7 — Differentiators and interop

- [x] Local grounded tutor: lexical retrieval over lesson chunks, citations, out-of-scope refusal, prompt-injection refusal, per-user 40/day cap, no network calls. Unit tests cover refusal and injection.
- [x] SCORM 1.2 manifest parsing, zip-slip guard, allowlisted CMI runtime, completion/score propagation, launch URL withheld unless `SCORM_PACKAGE_ORIGIN` is configured.
- [x] xAPI statement validation and org-scoped storage/query; progress application helper.
- [x] Signed payment webhook with replay window and idempotency; refunds revoke enrollment.
- [x] FSRS-4.5 scheduling + mastery model with unit tests.
- [ ] cmi5, LTI 1.3, skills graph UI, AI authoring assist, instructor copilot, PWA offline, Moodle/Teachable import — not implemented.
- [ ] Cloudinary/Stripe/Resend live behaviour — **unverified** (no credentials).

## Phase 8 — Hardening and launch

- [x] Security controls: strict validation at boundaries, no request-body spread, tenant scoping, answer-key isolation, webhook signature + replay + idempotency, cron auth, `no-store` on private responses, embed SSRF guard, httpOnly/sameSite cookies.
- [x] Accessibility baseline: skip link, landmarks, labelled inputs, focus-visible rings, ARIA progress bars, `aria-live` tutor output, native keyboard-operable media, reduced-motion CSS, plain-language errors, empty states.
- [x] `npm run typecheck` → exit 0.
- [x] `npm test` → **109 passed / 14 files**, exit 0 (unit + integration, isolated SQLite test DB; two consecutive full runs).
- [x] `npm run build` → exit 0, 27 routes compiled (all dynamic).
- [x] Dev server answers: `/api/health` 200 `{ok:true}`, `/` 200, `/courses/supply-chain-fundamentals` 200, `/login` 200.
- [x] `npm run lint` — added in Phase 10: ESLint 9 with `eslint-config-next` (core-web-vitals + TypeScript) in a flat `eslint.config.mjs`, `eslint .` with zero errors and zero warnings (checked with `--max-warnings=0`). Next 16 removed `next lint`, so the script calls ESLint directly.
- [ ] Playwright e2e and axe a11y suites — not created or run.
- [ ] Performance budgets (p95 < 300ms, LCP < 2.5s, 500 rps), observability, backup/restore drill — not measured.
- [ ] Deployed anywhere — not deployed.

## Phase 9 — Authoring, administration and README reconciliation

Each item below was claimed by `README.md` but had no UI or no implementation; they are now built and tested.

- [x] **Quiz builder UI** at `/admin/courses/[id]/quiz/[lessonId]`: create/edit pass mark, time limit, attempts, shuffle; add all 8 question types; delete a question; staff view includes answer keys while the learner view still withholds them. Services: `saveQuiz`, `updateQuiz`, `getQuizEditor`, `deleteQuestion`.
- [x] **Question integrity rules**: essay/file questions no longer demand an answer key (grading sends them to a human); single-answer questions reject multiple correct answers; numeric questions require a numeric key; deleting a question is refused once the quiz has attempts.
- [x] **Admin pages**: `/admin/team` (member list + role changes + add member), `/admin/audit` (org-wide log with actor), `/admin/courses/[id]/cohorts` (create cohort, seats, add member → enrolls). New service: `listCohorts`; `listAudit` now includes the actor.
- [x] **Adaptive review queue** at `/review`: due cards only, machine-gradable types only, no answer keys in the payload, answers grade through the same `gradeQuestion` used by attempts and reschedule with FSRS (`reviewCard`). Services: `listReviewQueue`, `answerReviewCard` in `src/lib/services/review.ts`.
- [x] **Certificate renewal requiring a new pass**: renewal is refused before expiry and without a passing attempt submitted after expiry; it issues a new certificate (new code, new snapshot, `renewedFrom`) while the expired one still verifies as expired. `Certificate` uniqueness changed from `(userId, courseId)` to an index so history is preserved.
- [x] Tests: `tests/integration/quiz-authoring.test.ts`, `tests/integration/admin-pages.test.ts`, `tests/integration/review-renewal.test.ts` — 18 new tests.
- [x] `npx tsc --noEmit` → exit 0.
- [x] `npm test` → **127 passed / 17 files**, exit 0.
- [x] `npm run build` → exit 0, 32 routes including `/review`, `/admin/team`, `/admin/audit`, `/admin/courses/[id]/cohorts` and `/admin/courses/[id]/quiz/[lessonId]`.
- [x] `npm run db:push` applied the certificate index change to `prisma/dev.db`.
- [ ] Browser click-through of the new forms — not run.

## Phase 10 — Lint and README reconciliation (final pass)

- [x] ESLint added as the project's static-analysis command (`eslint.config.mjs`, `npm run lint`), because the build record previously had no linter at all. The README's Commands table now lists it.
- [x] Three real findings fixed rather than suppressed:
  - `src/app/dashboard/page.tsx` called `Date.now()` during render to decide "expired"; expiry is now computed in `listMyCertificates` (service) and returned as `expired`.
  - `src/components/attempt-draft.tsx` called `setState` synchronously inside an effect; the status line is now written to its own node, which is a post-mount DOM sync rather than application state.
  - `eslint.config.mjs` / `postcss.config.mjs` used anonymous default exports; both now assign a named `config` first.
- [x] `npm run lint` → exit 0, zero warnings (`--max-warnings=0`).
- [x] `npm run typecheck` → exit 0.
- [x] `npm test` → **127 passed / 17 files**, exit 0.
- [x] `npm run build` → exit 0, 32 routes.
- [ ] Browser click-through — still not run (no Playwright/axe in the project).

## Phase 11 — Fresh-clone setup proof

The README's Quickstart was executed against a clean copy of the repository in a directory outside this checkout (`/tmp/lms-fresh`), created with `node_modules`, `.next`, `tests/.tmp`, `prisma/dev.db`, `tsconfig.tsbuildinfo` and `.env` all absent.

- [x] `npm install` → exit 0; the `@prisma/client` postinstall generated the client, and the explicit `npm run db:generate` afterwards also exited 0.
- [x] `cp .env.example .env` → exit 0 (no `.env` in the copy beforehand).
- [x] `npm run db:push` → exit 0, SQLite schema created.
- [x] `npm run seed` → exit 0, demo org/users/course/certificate created.
- [x] `npm run typecheck` → exit 0; `npm run lint` → exit 0; `npm test` → 127 passed / 17 files; `npm run build` → exit 0, 32 routes.
- [x] `npm run dev` (with `PORT` unset) bound `http://127.0.0.1:3000`: `/api/health` → `{"ok":true,"database":"up"}`, `/` → 200, `/login` → 200, `/courses/supply-chain-fundamentals` → 200, and `/dashboard`, `/admin`, `/review` → 307 to `/login` for an anonymous visitor.
- [x] **The `query_engine-windows.dll.node` EPERM did not occur in the clean copy** — the same command that fails in this checkout exits 0 there. Evidence that the failure is an external lock: in this checkout the DLL is held by a `next dev` server owned by another session (`PID 20432`, listener on port 49742, command line `...\03-lms\node_modules\next\dist\server\lib\start-server.js`), and `prisma generate` fails even after stopping every server this session started. The README now documents the prerequisite (stop any running dev/start server of the checkout before generating) under Troubleshooting, together with the `PORT` override that changes the dev-server port.
- [x] README Quickstart updated to the verified order, with an explicit `npm run db:generate` step and the typecheck/lint/test/build proof block.
- [x] `.gitignore` now excludes `prisma/dev.db`, `prisma/dev.db-journal` and `tsconfig.tsbuildinfo` so a fresh clone starts without a stale database or build cache.

## Journey coverage in the integration suite

| Journey | Test coverage | Status |
| --- | --- | --- |
| Author → publish → immutable version | `tests/integration/journey.test.ts` | passing |
| Learner enroll → learn → quiz timer → pass → certificate → verify | `journey.test.ts` (certificate + verification) | passing |
| Cross-tenant IDOR / RBAC matrix | `security.test.ts` | passing |
| SCORM / xAPI / payment refund | `interop.test.ts` | passing |
| CSV import, DSR export/delete | `security.test.ts` / service tests | passing |
| Cohort seats / announcement outbox | `interop.test.ts` / `journey.test.ts` | passing |
| Assignment submit → late penalty → grade → transcript | `assignments.test.ts` | passing |
| Browser-level click-through, a11y audit | — | **not run** |

## Unverified (must not be reported as working)

1. **Postgres.** Only SQLite was exercised. No Postgres server, no migration against Postgres, no provider-specific query was run.
2. **Cloudinary video upload/HLS/captions.**
3. **Stripe checkout, invoices, subscriptions, real webhook delivery.**
4. **Resend email delivery.**
5. **OAuth, magic links, MFA, device management.**
6. **SCORM package launch from a separate origin** (origin intentionally not configured).
7. **PDF certificates.**
8. **Playwright/axe/browser interaction and screen-reader pass.**
9. **Load, latency, and Core Web Vitals budgets.**
10. **Deployment, cron scheduling, backups.**

## Deviations

- SQLite instead of Postgres locally (Docker daemon down); schema is provider-neutral so the switch is a one-line datasource change plus migration.
- Own scrypt + HMAC session auth instead of Better Auth (no dependency, no credentials, no OAuth/MFA claims).
- Provider integrations are seams; no paid service was called.
- Rubric grading is one score + feedback per submission; weighted categories are fixed to assignments/quizzes rather than arbitrary custom categories.

## Phase 12 — Certificate revocation, end to end

- [x] `Certificate.revokedById` / `revokedReason` added beside `revokedAt`, so a revocation records who, when and why (`prisma db push`, no data loss; existing rows keep nulls).
- [x] `revokeCertificate(actor, certificateId, reason)` requires a reason (400 when blank), org scope (404 cross-tenant), `canManageCourse` (403 for learners and TAs), and refuses a second revocation (409). Writes the row and an audit entry `certificate.revoked` with the reason, code and learner.
- [x] `listCourseCertificates(actor, courseId)` powers the new staff page `/admin/courses/[id]/certificates`, linked from the course editor. Each row shows learner, issue/expiry, `valid` / `expired` / `revoked`, and for revoked ones the staff member, date and reason.
- [x] `revokeCertificateAction` follows the neighbouring staff actions (requireActor → service → `fail()` redirect with `?error=`, success `?revoked=1`).
- [x] Learner and public surfaces reflect it: dashboard shows a red revoked notice with reason and offers no renewal; `/verify/[code]` reports the revocation, date and reason; `/api/certificates/[code]/pdf` already answered 410 and is now covered by a test.
- [x] `tests/integration/certificate-revocation.test.ts`: revokes through the same service the action calls, asserts the persisted row (revokedAt/revokedById/revokedReason), the audit row, verification rejection, PDF 410, `listMyCertificates`, `listCourseCertificates`, and the 400/403/404/409 refusals.
- Evidence: `npx prisma db push --skip-generate` exit 0; `tsc --noEmit` exit 0; `eslint .` exit 0; `npm test` 129 tests / 18 files passing; `npm run build` exit 0.

## Phase 13 — Repository packaging (GitHub-ready)

- [x] `.gitignore` completed for a public checkout: secrets (`.env*`), dependencies, `.next`, coverage, test database, SQLite files, `*.tsbuildinfo`, editor/OS files, and `.agents/` (agent tooling, not application code).
- [x] `.github/workflows/ci.yml`: Node 20 (matches `engines`), `npm ci` with the npm cache, `db:generate`, `db:push`, then `typecheck`, `lint`, `test`, `build` as separate steps so a failure names the stage. Push to `main` and pull requests both run it; concurrent runs on the same ref cancel.
- [x] CI uses only synthetic values (`DATABASE_URL=file:./dev.db`, a placeholder `SESSION_SECRET`, a loopback `APP_ORIGIN`); the integration suite still creates its own isolated `tests/.tmp/test.db`.
- [ ] `LICENSE` — not added. The licence is the owner's choice; nothing in the app depends on it.
- [ ] Deployment (Vercel/Render) — still not done; see the Unverified list.

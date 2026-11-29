# QORVEXA Learn (`03-lms`)

A multi-tenant learning platform: authoring, delivery, cohort learning, server-timed assessments, gradebook, certificates with public verification, SCORM 1.2 + xAPI interoperability, payments, GDPR tooling, and a tutor that answers only from course content.

Built with Next.js App Router, TypeScript strict, Tailwind v4, Prisma, Vitest and ESLint. It runs with **no external accounts**: SQLite locally, own password/session implementation, and stubbed adapters where a paid provider is required.

## Quickstart

Run these in order. This exact sequence was verified against a clean copy of the repository (no `node_modules`, no `.next`, no generated Prisma client, no `.env`).

```bash
npm install                   # dependencies, plus a Prisma client generate from the postinstall hook
cp .env.example .env          # required: DATABASE_URL, SESSION_SECRET, APP_ORIGIN
npm run db:generate           # generate the Prisma client explicitly (same result as the install hook)
npm run db:push               # create the SQLite schema
npm run seed                  # demo org, courses, learners, certificate
npm run dev                   # http://127.0.0.1:3000
```

Before shipping a change, prove the checkout from a second terminal:

```bash
npm run typecheck             # strict TypeScript
npm run lint                  # ESLint, zero warnings
npm test                      # isolated SQLite test DB, then unit + integration
npm run build                 # production build
```

Demo accounts (after `npm run seed`), all password `Demo1234!`:

| Role | Email | What to try |
| --- | --- | --- |
| Owner | `admin@demo.test` | `/admin`, `/dashboard`, data export |
| Instructor | `tess@demo.test` | `/admin`, course editor, CSV report |
| Learner (in progress) | `lee@demo.test` | `/dashboard` → resume course |
| Learner (completed) | `mia@demo.test` | certificate + `/verify/<code>` |
| TA | `tao@demo.test` | read-only reports |

## Commands

| Command | What it proves |
| --- | --- |
| `npm run typecheck` | strict TypeScript, no `any` escape hatches |
| `npm run lint` | ESLint 9 flat config (`eslint-config-next` core-web-vitals + TypeScript), zero warnings |
| `npm test` | prepares an isolated test DB, then 100+ unit + integration tests |
| `npm run test:unit` | pure domain rules (grading, timers, progress, FSRS, certificates, xAPI, SCORM, CSV, URLs) |
| `npm run test:integration` | real Prisma against `tests/.tmp/test.db`: journeys, cross-tenant RBAC, interop |
| `npm run build` | production Next.js build |
| `npm run db:push` / `npm run seed` | schema + demo data |

Tests never touch `prisma/dev.db`: `scripts/prepare-test-db.mjs` pushes the schema to `tests/.tmp/test.db` and Vitest points `DATABASE_URL` there.

### Troubleshooting

**`EPERM: operation not permitted, rename ... query_engine-windows.dll.node` during `prisma generate` (Windows).** The Prisma query engine is a native DLL, and Windows keeps a DLL locked while a process has it loaded. If a `next dev` or `next start` process for this checkout is running, generate cannot replace the file — including a server started from another terminal or another agent session. Stop those servers, then run `npm run db:generate` again; a fresh clone with no server running generates on the first try. This is a file lock, not a schema, target or environment problem, so there is nothing to configure.

**The dev server came up on a port other than 3000.** Next honours a `PORT` environment variable, so an exported `PORT=0` (some sandboxes set it) makes `npm run dev` bind to a random free port. Unset it (`unset PORT`) or run `PORT=3000 npm run dev` to get http://127.0.0.1:3000.

## What is implemented

**Identity & tenancy** — organizations, users with roles `owner/admin/instructor/ta/learner`, scrypt password hashes, opaque session tokens stored only as HMAC-SHA256 hashes, HTTP-only cookies, session revocation. RBAC is deny-by-default in `src/lib/domain/access.ts`; every service loads the row, checks the org, then the role or course ownership.

**Catalog & authoring** — draft → published → archived, immutable `CourseVersion` snapshot on publish, sections and lessons (text, video, audio, PDF, embed, quiz, assignment, live link), ordering, free previews, drip release (`releaseAfterDays`), search, per-course pricing and certificate validity.

**In-app authoring** — a quiz builder at `/admin/courses/[id]/quiz/[lessonId]`: create or edit pass mark, time limit, attempts and shuffle; add all 8 question types with points, options, answer keys, numeric tolerance and explanations; delete a question (blocked once the course has attempts, so past results stay reproducible).

**Delivery** — enrollment (self, CSV, cohort), resume, weighted course progress, per-lesson completion rules, bookmarks, private notes, announcements, per-lesson discussion, outbox-backed notifications.

**Assessment** — 8 question types, per-question points, partial credit, negative marking, pass rules, attempt caps, per-attempt deterministic shuffle, server-authoritative deadline with 30-second grace, idempotent submit, answer keys withheld until submission, integrity signals (blur count, multi-session anomaly), mastery and FSRS review scheduling.

**Assignments & gradebook** — instructors create assignments on any lesson, learners submit text or an https file link, grading applies the late policy (10%/day, capped at 50%), writes a gradebook row, marks the lesson complete for that learner, and cannot be replaced once graded. Two weighted categories (assignments/quizzes, configurable per course, must total 100) feed a per-course transcript with itemized scores.

**Gradebook & evidence** — weighted categories, late policy, transcripts, certificate eligibility snapshot, 128-bit verification code, expiry from completion date, renewal requiring a new pass after expiry (the expired credential stays verifiable as expired, the renewed one gets a fresh code and snapshot), staff revocation at `/admin/courses/[id]/certificates` (a required reason is recorded with the revoking staff member and time; the credential stays verifiable as revoked, the PDF download is refused, and the learner sees the revocation on their dashboard), and a dependency-free PDF certificate generated from the immutable snapshot.

**Administration** — organization-wide audit log with actor identity, member/role management (add a member, change any role; only an owner can grant ownership), and cohorts per course (seats, start date, add a learner by email which enrolls them with `source: cohort`). Each surface is gated by the same permission table as the services behind it.

**Interop** — SCORM 1.2 manifest parsing with zip-slip guards, CMI allowlist runtime, completion/score applied to progress; xAPI statement validation and storage scoped per org; signed, idempotent payment webhook with refund → enrollment revocation; transactional outbox with retries and dead-lettering.

**Differentiators** — local extractive tutor with citations, out-of-scope refusal, prompt-injection refusal and a 40/day cap; adaptive review queue at `/review` (FSRS-due cards, answer keys withheld, answers regrade and reschedule the card); cohort seats and membership; DSR export/erasure; CSV reports; audit log; health endpoint.

**Accessibility** — semantic landmarks, skip link, visible focus rings, labelled controls, `aria-live` for tutor responses, progress bars with ARIA values, keyboard-operable player controls (native `<video>`), reduced-motion support, no color-only status.

## Security controls

- Every service takes an explicit `Actor` and checks org + role before reading or writing; tests attempt cross-tenant IDOR on courses, lessons, attempts, certificates and payments.
- Input is validated at the boundary (`zod`, domain guards); services never spread request bodies into Prisma.
- Rich text is rendered as text (`whitespace-pre-wrap`), never `dangerouslySetInnerHTML`.
- Embed URLs must be public `http(s)`; loopback, RFC1918, link-local and IPv6 ULA addresses are rejected (`isPublicHttpUrl`, unit-tested).
- Assessment answers are removed before an attempt is returned; grading happens server-side from the stored answer key.
- Payment webhooks require HMAC-SHA256 over the raw body, a 5-minute replay window, and an idempotency key stored in `WebhookEvent`.
- Cron endpoints require `CRON_SECRET` compared in constant time; reports and exports are `private, no-store`.
- SCORM `suspend_data` capped, CMI keys allowlisted, package JS must be served from a separate origin (`SCORM_PACKAGE_ORIGIN`) — absent, launch URLs are withheld rather than served from the app origin.
- Cookies are `httpOnly`, `sameSite=lax`, `secure` in production.

## Architecture

```
src/app/            routes: marketing/catalog, learn, admin, api
src/app/actions.ts  server actions for UI mutations
src/lib/domain/     pure rules (no Prisma) — progress, grading, attempts, certificates, money, access, csv, FSRS, xAPI, SCORM, tutor, URLs
src/lib/services/   Prisma-backed use cases shared by actions, routes and tests
prisma/schema.prisma
tests/unit          domain rules
tests/integration   journeys + security + interop against a real database
```

The tutor is provider-free by design: it retrieves lesson chunks, scores them lexically, refuses when evidence is weak, and cites lesson ids. There is no network call, so course content cannot exfiltrate data.

## Configuration

See `.env.example`. `DATABASE_URL`, `SESSION_SECRET` and `APP_ORIGIN` are required. `PAYMENTS_ENABLED`, `AI_TUTOR_ENABLED` toggle features. `STRIPE_*`, `RESEND_*`, `CLOUDINARY_*` are read by adapter seams; without them the app uses stub behaviour and live provider calls are **not** exercised.

## Deviations from the approved plan (honest)

1. **SQLite instead of Postgres locally.** Docker was installed but its daemon was not running, so no Postgres server was available. The Prisma schema deliberately uses no enums, `Json` columns, arrays or provider-specific SQL; `provider = "postgresql"` is a one-line switch plus a migration. The integration suite therefore ran against SQLite, **not** Postgres.
2. **Own auth instead of Better Auth.** Better Auth was not installed and no OAuth/MFA credentials exist. Passwords use Node `scrypt`; sessions use random 256-bit tokens stored as HMAC hashes. Magic links, OAuth, MFA and device management are **not** implemented; email verification and password reset are not implemented.
3. **Provider adapters are seams.** Cloudinary signed uploads/HLS, Stripe Checkout/invoices/subscriptions, Resend email and object storage are represented by service boundaries and webhook handling, but no live provider call was made or verified.
4. **SCORM package hosting is intentionally unset.** Packages must be served from a separate origin; without `SCORM_PACKAGE_ORIGIN` a launch URL is withheld (secure default) instead of serving third-party JS from the app.
5. **Rubric grading is simplified.** A submission receives one score plus feedback, not a multi-criterion rubric grid; weighted categories are the two fixed ones (assignments, quizzes), configurable per course, not arbitrary user-defined categories.
6. **Attempt autosave is browser-local.** Answers are saved to `localStorage` every 3 seconds and restored after reload; they are not persisted server-side mid-attempt.
7. **No Playwright/axe/e2e suite.** Verification is unit + integration + typecheck + production build; browser-level a11y and e2e were not run.
8. **Postgres/Neon/Supabase, Vercel cron, Cloudflare, custom domains** were not exercised.
9. **Renewal needs an auto-graded quiz pass.** It is earned by passing a quiz in the same course after expiry; a course with no quiz cannot issue a renewal automatically, and renewal is self-service only (the learner is the certificate owner).
10. **One certificate row per issue.** Renaming the unique key on `(userId, courseId)` to an index means renewal creates a second row; `issueCertificateFor` still returns the current unexpired, unrevoked credential.

## Verification record

See `IMPLEMENTATION-PLAN.md` for the phase-by-phase record with the exact commands that passed in this session: 129 tests across 18 files, a clean lint and typecheck, a production build, and a running demo.

Every push and pull request runs the same four commands in `.github/workflows/ci.yml` (Node 20, npm cache), so the checks below are enforced, not just documented. `LICENSE` is intentionally absent — add the licence you want before publishing.

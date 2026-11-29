import Link from "next/link";
import { requireActor } from "@/lib/auth-server";
import { listMyEnrollments } from "@/lib/services/learning";
import { listMyCertificates } from "@/lib/services/certificates";
import { eraseAccountAction, renewCertificateAction } from "@/app/actions";
import { badge, button, buttonQuiet, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "My learning" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; renewed?: string }>;
}) {
  const actor = await requireActor();
  const { error, renewed } = await searchParams;
  const [enrollments, certificates] = await Promise.all([listMyEnrollments(actor), listMyCertificates(actor)]);

  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <p className={badge}>{actor.role}</p>
        <h1 className="text-3xl font-black tracking-tight">Welcome back, {actor.name.split(" ")[0]}</h1>
        <p className={muted}>Pick up where you stopped. Everything here is tied to your account.</p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {renewed && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Certificate renewed with a new verification code. The expired one still verifies as expired.
        </p>
      )}

      <section aria-labelledby="courses-heading" className="space-y-4">
        <h2 id="courses-heading" className="text-xl font-bold">
          Your courses
        </h2>
        {enrollments.length === 0 ? (
          <div className={card}>
            <p className="font-semibold">No enrollments yet.</p>
            <Link className="mt-2 inline-block font-semibold text-accent" href="/">
              Browse the catalog →
            </Link>
          </div>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {enrollments.map((enrollment) => (
              <li key={enrollment.id} className={card}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-bold">{enrollment.course.title}</h3>
                  <span className={enrollment.status === "completed" ? badge : muted}>{enrollment.status}</span>
                </div>
                <div className="mt-3">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>
                      {enrollment.lessonsDone}/{enrollment.lessonsTotal} lessons
                    </span>
                    <span>{enrollment.percent}%</span>
                  </div>
                  <div
                    className="mt-1 h-2 overflow-hidden rounded-full bg-line"
                    role="progressbar"
                    aria-valuenow={enrollment.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${enrollment.course.title} progress`}
                  >
                    <div className="h-full rounded-full bg-accent" style={{ width: `${enrollment.percent}%` }} />
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
                  <Link className="text-accent" href={`/learn/${enrollment.courseId}`}>
                    {enrollment.percent === 0 ? "Start course" : enrollment.percent === 100 ? "Review" : "Continue"} →
                  </Link>
                  <Link className="text-muted hover:text-accent" href={`/transcript/${enrollment.courseId}`}>
                    Transcript
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="certificates-heading" className="space-y-4">
        <h2 id="certificates-heading" className="text-xl font-bold">
          Certificates
        </h2>
        {certificates.length === 0 ? (
          <p className={muted}>Complete a course to earn a verifiable certificate.</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {certificates.map((certificate) => (
              <li key={certificate.id} className={card}>
                <p className="font-bold">{certificate.course.title}</p>
                <p className={muted}>
                  Issued {certificate.issuedAt.toLocaleDateString()}
                  {certificate.expiresAt ? ` · expires ${certificate.expiresAt.toLocaleDateString()}` : " · never expires"}
                  {certificate.expired ? " · expired" : ""}
                </p>
                {certificate.revokedAt && (
                  <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    <span className="font-semibold">Revoked {certificate.revokedAt.toLocaleDateString()} by the issuer.</span>
                    {certificate.revokedReason ? ` Reason: ${certificate.revokedReason}.` : ""} This credential is no longer
                    valid and cannot be downloaded.
                  </p>
                )}
                <Link className="mt-2 inline-block text-sm font-semibold text-accent" href={`/verify/${certificate.code}`}>
                  Public verification page →
                </Link>
                {certificate.expired && (
                  <form action={renewCertificateAction} className="mt-3 space-y-1 border-t border-line pt-3">
                    <input type="hidden" name="certificateId" value={certificate.id} />
                    <p className={muted}>Pass a quiz in this course again, then renew for a fresh validity window.</p>
                    <button className={button} type="submit">
                      Renew certificate
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="privacy-heading" className={`${card} space-y-4`}>
        <h2 id="privacy-heading" className="text-xl font-bold">
          Your data
        </h2>
        <p className={muted}>Download every row tied to your account, or erase it. Erasure is immediate and irreversible.</p>
        <a className={buttonQuiet} href="/api/me/export" download>
          Download my data (JSON)
        </a>
        <details className="rounded-xl border border-line p-4">
          <summary className="cursor-pointer font-semibold">Delete my account</summary>
          <form action={eraseAccountAction} className="mt-3 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className={label} htmlFor="delete-password">
                Confirm your password
              </label>
              <input className={input} id="delete-password" name="password" type="password" required />
            </div>
            <button type="submit" className="rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700">
              Permanently delete
            </button>
          </form>
        </details>
      </section>
    </div>
  );
}

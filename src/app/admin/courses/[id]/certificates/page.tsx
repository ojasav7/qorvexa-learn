import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { getEditorCourse } from "@/lib/services/courses";
import { listCourseCertificates } from "@/lib/services/certificates";
import { revokeCertificateAction } from "@/app/actions";
import { badge, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Certificates" };

export default async function CourseCertificatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; revoked?: string }>;
}) {
  const { id } = await params;
  const flags = await searchParams;
  const actor = await requireActor();
  if (!can(actor.role, "course:update")) redirect("/dashboard");

  let course;
  try {
    course = await getEditorCourse(actor, id);
  } catch {
    notFound();
  }
  const certificates = await listCourseCertificates(actor, id);
  const revokedCount = certificates.filter((certificate) => certificate.revokedAt).length;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href={`/admin/courses/${id}`}>
          ← {course.title}
        </Link>
        <p className={badge}>Certificates</p>
        <h1 className="text-3xl font-black tracking-tight">Issued credentials</h1>
        <p className={muted}>
          Revoking a certificate keeps it on the public verification page, marked as revoked, and blocks its PDF
          download. The learner sees the revocation and the reason on their dashboard. This cannot be undone.
        </p>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {flags.revoked && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Certificate revoked. The learner has been notified through their dashboard.
        </p>
      )}

      <section aria-labelledby="issued-heading" className="space-y-3">
        <h2 id="issued-heading" className="text-xl font-bold">
          Certificates ({certificates.length}
          {revokedCount > 0 ? ` · ${revokedCount} revoked` : ""})
        </h2>
        {certificates.length === 0 ? (
          <p className={muted}>No certificate has been issued for this course yet.</p>
        ) : (
          <ul className="space-y-3">
            {certificates.map((certificate) => {
              const status = certificate.revokedAt ? "revoked" : certificate.expired ? "expired" : "valid";
              return (
                <li key={certificate.id} className={`${card} space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{certificate.user.name}</p>
                      <p className={muted}>{certificate.user.email}</p>
                    </div>
                    <span
                      className={
                        status === "valid"
                          ? badge
                          : "rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-red-800"
                      }
                    >
                      {status}
                    </span>
                  </div>
                  <p className={muted}>
                    Issued {certificate.issuedAt.toLocaleDateString()}
                    {certificate.expiresAt ? ` · expires ${certificate.expiresAt.toLocaleDateString()}` : " · never expires"}
                    {" · "}
                    <Link className="font-semibold text-accent" href={`/verify/${certificate.code}`}>
                      verification page
                    </Link>
                  </p>

                  {certificate.revokedAt ? (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                      <p className="font-semibold">Revoked {certificate.revokedAt.toLocaleDateString()}</p>
                      <p>By {certificate.revokedBy?.name ?? "a former staff member"}</p>
                      <p>Reason: {certificate.revokedReason ?? "not recorded"}</p>
                    </div>
                  ) : (
                    <form action={revokeCertificateAction} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                      <input type="hidden" name="courseId" value={id} />
                      <input type="hidden" name="certificateId" value={certificate.id} />
                      <div className="min-w-56 flex-1 space-y-1">
                        <label className={label} htmlFor={`reason-${certificate.id}`}>
                          Reason for revoking
                        </label>
                        <input
                          className={input}
                          id={`reason-${certificate.id}`}
                          name="reason"
                          minLength={3}
                          maxLength={500}
                          placeholder="e.g. Assessment integrity violation"
                          required
                        />
                      </div>
                      <button type="submit" className="rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700">
                        Revoke certificate
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

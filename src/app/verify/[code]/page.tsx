import { verifyCertificate } from "@/lib/services/certificates";
import { card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Verify a certificate" };

export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const certificate = await verifyCertificate(code);

  if (!certificate) {
    return (
      <div className={`${card} mx-auto max-w-xl space-y-3`}>
        <h1 className="text-2xl font-black">Certificate not found</h1>
        <p className={muted}>No certificate exists for that code. Check the link, or ask the issuer.</p>
      </div>
    );
  }

  return (
    <article className={`${card} mx-auto max-w-xl space-y-4`} aria-labelledby="verify-heading">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Certificate verification</p>
      <h1 id="verify-heading" className="text-3xl font-black tracking-tight">
        {certificate.valid ? "Valid certificate" : "This certificate is not valid"}
      </h1>
      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="font-semibold text-muted">Learner</dt>
          <dd className="text-lg font-bold">{certificate.learnerName}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted">Course</dt>
          <dd className="text-lg font-bold">{certificate.courseTitle}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted">Issued by</dt>
          <dd>{certificate.orgName}</dd>
        </div>
        <div>
          <dt className="font-semibold text-muted">Issued</dt>
          <dd>{certificate.issuedAt.toLocaleDateString()}</dd>
        </div>
        {certificate.expiresAt && (
          <div>
            <dt className="font-semibold text-muted">Expires</dt>
            <dd>{certificate.expiresAt.toLocaleDateString()}</dd>
          </div>
        )}
      </dl>
      {certificate.revoked && (
        <div role="alert" className="space-y-1 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-semibold">This certificate was revoked by the issuer.</p>
          {certificate.revokedAt && <p>Revoked {certificate.revokedAt.toLocaleDateString()}.</p>}
          {certificate.revokedReason && <p>Reason: {certificate.revokedReason}</p>}
          <p>It no longer attests to the course completion shown above.</p>
        </div>
      )}
      <p className="text-xs text-muted">Verification code: {certificate.code}</p>
      {certificate.valid && (
        <a
          className="inline-flex rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white"
          href={`/api/certificates/${certificate.code}/pdf`}
        >
          Download certificate PDF
        </a>
      )}
    </article>
  );
}

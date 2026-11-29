import { certificatePdf } from "@/lib/domain/certificate-pdf";
import { parseJson } from "@/lib/json";
import { verifyCertificate } from "@/lib/services/certificates";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const certificate = await verifyCertificate(code);
  if (!certificate) return Response.json({ error: "Certificate not found." }, { status: 404 });
  if (certificate.revoked) return Response.json({ error: "This certificate was revoked." }, { status: 410 });

  const snapshot = parseJson<{ learnerName?: string; courseTitle?: string; orgName?: string }>(certificate.snapshot, {});
  const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  const bytes = certificatePdf({
    learnerName: snapshot.learnerName ?? certificate.learnerName,
    courseTitle: snapshot.courseTitle ?? certificate.courseTitle,
    orgName: snapshot.orgName ?? certificate.orgName,
    issuedAt: certificate.issuedAt,
    expiresAt: certificate.expiresAt,
    code: certificate.code,
    verifyUrl: `${origin}/verify/${certificate.code}`,
  });

  return new Response(bytes, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="certificate-${certificate.code}.pdf"`,
      "cache-control": "public, max-age=3600",
    },
  });
}

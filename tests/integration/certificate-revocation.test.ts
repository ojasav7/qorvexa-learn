import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createUser } from "@/lib/services/accounts";
import { addLesson, addSection, createCourse } from "@/lib/services/courses";
import {
  issueCertificateFor,
  listCourseCertificates,
  listMyCertificates,
  revokeCertificate,
  verifyCertificate,
} from "@/lib/services/certificates";
import { GET as getCertificatePdf } from "@/app/api/certificates/[code]/pdf/route";
import { resetDb, seed } from "./helpers";

beforeEach(resetDb);

/** The credential a staff member sees on `/admin/courses/[id]/certificates`. */
async function issuedCertificate() {
  const seeded = await seed();
  const course = await createCourse(seeded.instructor, { title: "Revocable course", certificateValidityMonths: 12 });
  const section = await addSection(seeded.instructor, course.id, "Week 1");
  await addLesson(seeded.instructor, section.id, { title: "Intro", type: "text", content: "Welcome." });
  const certificate = await issueCertificateFor(seeded.learner.id, course.id);
  return { ...seeded, course, certificate };
}

function pdfRequest(code: string) {
  return getCertificatePdf(new Request(`http://127.0.0.1:3000/api/certificates/${code}/pdf`), {
    params: Promise.resolve({ code }),
  });
}

describe("certificate revocation", () => {
  it("persists who/when/why, audits it, and flags the credential everywhere it is shown", async () => {
    const { instructor, learner, course, certificate } = await issuedCertificate();

    const before = await pdfRequest(certificate.code);
    expect(before.status).toBe(200);

    const revoked = await revokeCertificate(instructor, certificate.id, "Assessment integrity violation");
    expect(revoked.revokedAt).toBeInstanceOf(Date);
    expect(revoked.revokedById).toBe(instructor.id);
    expect(revoked.revokedReason).toBe("Assessment integrity violation");

    // The row keeps its facts, so revocation is a flag rather than a delete.
    const persisted = await prisma.certificate.findUnique({ where: { id: certificate.id } });
    expect(persisted?.code).toBe(certificate.code);
    expect(persisted?.revokedAt).toBeInstanceOf(Date);
    expect(persisted?.revokedById).toBe(instructor.id);
    expect(persisted?.revokedReason).toBe("Assessment integrity violation");

    const audit = await prisma.auditLog.findFirst({
      where: { action: "certificate.revoked", entity: "certificate", entityId: certificate.id },
    });
    expect(audit?.actorId).toBe(instructor.id);
    expect(audit?.meta).toContain("Assessment integrity violation");

    // Public verification rejects it and shows why.
    const verification = await verifyCertificate(certificate.code);
    expect(verification?.valid).toBe(false);
    expect(verification?.revoked).toBe(true);
    expect(verification?.revokedReason).toBe("Assessment integrity violation");

    // The PDF download that used to work now refuses.
    const after = await pdfRequest(certificate.code);
    expect(after.status).toBe(410);

    // The learner's own list keeps the row but marks it revoked, not merely expired.
    const mine = await listMyCertificates(learner);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.revokedAt).toBeInstanceOf(Date);
    expect(mine[0]?.revokedReason).toBe("Assessment integrity violation");
    expect(mine[0]?.expired).toBe(false);

    // Staff see the credential with the revoker's name and the reason.
    const staffView = await listCourseCertificates(instructor, course.id);
    expect(staffView).toHaveLength(1);
    expect(staffView[0]?.revokedBy?.name).toBe("Tess Teacher");
    expect(staffView[0]?.revokedReason).toBe("Assessment integrity violation");
  });

  it("keeps revocation to the course's own staff and refuses double or unexplained revocation", async () => {
    const { owner, instructor, learner, other, course, certificate } = await issuedCertificate();

    const ta = await createUser(owner, {
      email: `ta-${Date.now()}@acme.test`,
      name: "Tia Assistant",
      role: "ta",
      password: "Password123!",
    });

    await expect(revokeCertificate(learner, certificate.id, "I do not like it")).rejects.toMatchObject({ status: 403 });
    await expect(revokeCertificate(ta, certificate.id, "Grading dispute")).rejects.toMatchObject({ status: 403 });
    // Another organization cannot even see the certificate.
    await expect(revokeCertificate(other, certificate.id, "Not ours")).rejects.toMatchObject({ status: 404 });
    // A missing reason is a validation error, not a silent empty revocation.
    await expect(revokeCertificate(instructor, certificate.id, "   ")).rejects.toMatchObject({ status: 400 });
    await expect(revokeCertificate(instructor, certificate.id, "")).rejects.toMatchObject({ status: 400 });
    expect(await prisma.certificate.findUnique({ where: { id: certificate.id } })).toMatchObject({ revokedAt: null });

    await revokeCertificate(instructor, certificate.id, "Issued in error");
    await expect(revokeCertificate(instructor, certificate.id, "Issued in error")).rejects.toMatchObject({ status: 409 });
    await expect(revokeCertificate(owner, "missing-certificate", "Issued in error")).rejects.toMatchObject({ status: 404 });

    // The staff list itself refuses non-managing roles and other organizations.
    await expect(listCourseCertificates(learner, course.id)).rejects.toMatchObject({ status: 403 });
    await expect(listCourseCertificates(ta, course.id)).rejects.toMatchObject({ status: 403 });
    await expect(listCourseCertificates(other, course.id)).rejects.toMatchObject({ status: 404 });
  });
});

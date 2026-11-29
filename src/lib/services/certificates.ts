import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { certificateValid, expiryFrom, verificationCode } from "@/lib/domain/certificates";
import { toJson } from "@/lib/json";
import { ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";

type SnapshotInput = {
  learnerName: string;
  learnerEmail: string;
  courseTitle: string;
  orgName: string;
  courseVersion: number;
  issuedAt: Date;
};

function snapshotFor(input: SnapshotInput, extra: Record<string, unknown> = {}): string {
  return toJson({
    learnerName: input.learnerName,
    learnerEmail: input.learnerEmail,
    courseTitle: input.courseTitle,
    orgName: input.orgName,
    courseVersion: input.courseVersion,
    issuedAt: input.issuedAt.toISOString(),
    ...extra,
  });
}

/**
 * Idempotent per validity window: a learner holds at most one unexpired,
 * unrevoked certificate per course. The snapshot is written at issue time and
 * never re-rendered from mutable data, so a renamed course cannot silently
 * rewrite an old credential.
 */
export async function issueCertificateFor(userId: string, courseId: string) {
  const now = new Date();
  const existing = await prisma.certificate.findFirst({
    where: { userId, courseId, revokedAt: null },
    orderBy: { issuedAt: "desc" },
  });
  if (existing && certificateValid(existing, now)) return existing;

  const [user, course] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, include: { org: true } }),
    prisma.course.findUnique({ where: { id: courseId }, include: { org: true } }),
  ]);
  if (!user || !course || user.orgId !== course.orgId) throw new ServiceError("Cannot issue a certificate across organizations.", 400);

  const issuedAt = now;
  try {
    return await prisma.certificate.create({
      data: {
        orgId: course.orgId,
        userId,
        courseId,
        code: verificationCode(randomBytes(16)),
        issuedAt,
        expiresAt: expiryFrom(issuedAt, course.certificateValidityMonths),
        snapshot: snapshotFor({
          learnerName: user.name,
          learnerEmail: user.email,
          courseTitle: course.title,
          orgName: course.org.name,
          courseVersion: course.version,
          issuedAt,
        }),
      },
    });
  } catch {
    // Two concurrent completions: the latest row wins and no duplicate is created twice.
    const row = await prisma.certificate.findFirst({ where: { userId, courseId }, orderBy: { issuedAt: "desc" } });
    if (row) return row;
    throw new ServiceError("Could not issue the certificate.", 500);
  }
}

/**
 * Renewal is earned, not granted: the old credential must have expired and the
 * learner must have passed a quiz in the same course after that expiry. The
 * expired certificate stays verifiable (as expired) and a new one is issued.
 */
export async function renewCertificate(actor: Actor, certificateId: string) {
  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
    include: { course: { include: { org: true } }, user: true },
  });
  if (!certificate || !sameOrg(certificate.orgId, actor.orgId)) throw new ServiceError("Certificate not found.", 404);
  if (certificate.userId !== actor.id) throw new ServiceError("You can only renew your own certificate.", 403);
  if (certificate.revokedAt) throw new ServiceError("A revoked certificate cannot be renewed.", 409);

  const now = new Date();
  if (!certificate.expiresAt) return certificate;
  if (now.getTime() <= certificate.expiresAt.getTime()) {
    throw new ServiceError("This certificate has not expired yet.", 409);
  }

  const newPass = await prisma.attempt.findFirst({
    where: {
      userId: actor.id,
      passed: true,
      submittedAt: { gt: certificate.expiresAt },
      quiz: { lesson: { section: { courseId: certificate.courseId } } },
    },
    orderBy: { submittedAt: "desc" },
  });
  if (!newPass) throw new ServiceError("Pass a quiz in this course again to renew your certificate.", 409);

  const renewed = await prisma.certificate.create({
    data: {
      orgId: certificate.orgId,
      userId: certificate.userId,
      courseId: certificate.courseId,
      code: verificationCode(randomBytes(16)),
      issuedAt: now,
      expiresAt: expiryFrom(now, certificate.course.certificateValidityMonths),
      snapshot: snapshotFor(
        {
          learnerName: certificate.user.name,
          learnerEmail: certificate.user.email,
          courseTitle: certificate.course.title,
          orgName: certificate.course.org.name,
          courseVersion: certificate.course.version,
          issuedAt: now,
        },
        { renewedFrom: certificate.code },
      ),
    },
  });
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "certificate.renewed",
    entity: "certificate",
    entityId: renewed.id,
    meta: { previous: certificate.code, attempt: newPass.id },
  });
  return renewed;
}

export async function verifyCertificate(code: string) {
  const certificate = await prisma.certificate.findUnique({
    where: { code },
    include: { user: { select: { name: true } }, course: { select: { title: true, org: { select: { name: true } } } } },
  });
  if (!certificate) return null;
  const valid = certificateValid(certificate, new Date());
  return {
    code: certificate.code,
    valid,
    revoked: Boolean(certificate.revokedAt),
    revokedAt: certificate.revokedAt,
    revokedReason: certificate.revokedReason,
    issuedAt: certificate.issuedAt,
    expiresAt: certificate.expiresAt,
    learnerName: certificate.user.name,
    courseTitle: certificate.course.title,
    orgName: certificate.course.org.name,
    snapshot: certificate.snapshot,
  };
}

export async function listMyCertificates(actor: Actor) {
  const certificates = await prisma.certificate.findMany({
    where: { userId: actor.id },
    include: { course: { select: { title: true, slug: true } } },
    orderBy: { issuedAt: "desc" },
  });
  // Expiry is decided here rather than in the page so rendering stays pure.
  const now = Date.now();
  return certificates.map((certificate) => ({
    ...certificate,
    expired: !certificate.revokedAt && certificate.expiresAt !== null && certificate.expiresAt.getTime() < now,
  }));
}

/** Staff view of every credential issued for one course, including who revoked it and why. */
export async function listCourseCertificates(actor: Actor, courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, orgId: true, instructorId: true },
  });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId)) throw new ServiceError("Not your course.", 403);

  const now = Date.now();
  const certificates = await prisma.certificate.findMany({
    where: { courseId },
    include: {
      user: { select: { name: true, email: true } },
      revokedBy: { select: { name: true } },
    },
    orderBy: { issuedAt: "desc" },
  });
  return certificates.map((certificate) => ({
    ...certificate,
    expired: !certificate.revokedAt && certificate.expiresAt !== null && certificate.expiresAt.getTime() < now,
  }));
}

/**
 * Revocation is permanent: the row keeps the credential facts so it still
 * verifies, but as revoked, with the issuing org's reason on the record.
 */
export async function revokeCertificate(actor: Actor, certificateId: string, reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < 3) throw new ServiceError("Give a reason for the revocation (at least 3 characters).", 400);

  const certificate = await prisma.certificate.findUnique({ where: { id: certificateId }, include: { course: true } });
  if (!certificate || !sameOrg(certificate.orgId, actor.orgId)) throw new ServiceError("Certificate not found.", 404);
  if (!canManageCourse(actor.role, actor.id, certificate.course.instructorId)) throw new ServiceError("Not your course.", 403);
  if (certificate.revokedAt) throw new ServiceError("This certificate is already revoked.", 409);

  const revokedAt = new Date();
  const revoked = await prisma.certificate.update({
    where: { id: certificateId },
    data: { revokedAt, revokedById: actor.id, revokedReason: trimmed },
  });
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "certificate.revoked",
    entity: "certificate",
    entityId: certificateId,
    meta: { reason: trimmed, code: certificate.code, learner: certificate.userId },
  });
  return revoked;
}

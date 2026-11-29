import { prisma } from "@/lib/db";
import { registerOrg, createUser, type Actor } from "@/lib/services/accounts";

let counter = 0;

/** Deletes every row in FK-safe order so each test starts from a known state. */
export async function resetDb() {
  await prisma.webhookEvent.deleteMany();
  await prisma.tutorUsage.deleteMany();
  await prisma.reviewCard.deleteMany();
  await prisma.mastery.deleteMany();
  await prisma.lessonSkill.deleteMany();
  await prisma.skill.deleteMany();
  await prisma.scormRegistration.deleteMany();
  await prisma.xapiStatement.deleteMany();
  await prisma.dataRequest.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.coupon.deleteMany();
  await prisma.featureFlag.deleteMany();
  await prisma.cohortMember.deleteMany();
  await prisma.cohort.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.post.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.note.deleteMany();
  await prisma.bookmark.deleteMany();
  await prisma.certificate.deleteMany();
  await prisma.gradeEntry.deleteMany();
  await prisma.submission.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.attempt.deleteMany();
  await prisma.question.deleteMany();
  await prisma.questionBank.deleteMany();
  await prisma.quiz.deleteMany();
  await prisma.courseProgress.deleteMany();
  await prisma.lessonProgress.deleteMany();
  await prisma.enrollment.deleteMany();
  await prisma.courseVersion.deleteMany();
  await prisma.lesson.deleteMany();
  await prisma.section.deleteMany();
  await prisma.course.deleteMany();
  await prisma.outbox.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organization.deleteMany();
}

export type Seeded = { owner: Actor; instructor: Actor; learner: Actor; other: Actor };

/** Two orgs, an instructor and a learner in the first, an outsider in the second. */
export async function seed(): Promise<Seeded> {
  counter += 1;
  const suffix = `${Date.now()}-${counter}`;
  const owner = await registerOrg({
    orgName: "Acme Learning",
    orgSlug: `acme-${suffix}`,
    name: "Ava Owner",
    email: `owner-${suffix}@acme.test`,
    password: "Password123!",
  });
  const instructor = await createUser(owner, {
    email: `teacher-${suffix}@acme.test`,
    name: "Tess Teacher",
    role: "instructor",
    password: "Password123!",
  });
  const learner = await createUser(owner, {
    email: `learner-${suffix}@acme.test`,
    name: "Lee Learner",
    role: "learner",
    password: "Password123!",
  });
  const otherOwner = await registerOrg({
    orgName: "Other Org",
    orgSlug: `other-${suffix}`,
    name: "Otto Other",
    email: `otto-${suffix}@other.test`,
    password: "Password123!",
  });
  return { owner, instructor, learner, other: otherOwner };
}

export function orgASlug(owner: Actor): string {
  return `acme-${owner.id}`;
}

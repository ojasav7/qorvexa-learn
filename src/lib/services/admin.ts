import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { canManageCourse, ROLES, sameOrg } from "@/lib/domain/access";
import { parseLearnerCsv } from "@/lib/domain/csv";
import { hashPassword, verifyPassword } from "@/lib/password";
import { toJson } from "@/lib/json";
import { requirePermission, ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";

async function ownedCourse(actor: Actor, courseId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId) && actor.role !== "ta" && actor.role !== "admin" && actor.role !== "owner") {
    throw new ServiceError("Not your course.", 403);
  }
  return course;
}

export async function courseStats(actor: Actor, courseId: string) {
  requirePermission(actor, "report:read");
  await ownedCourse(actor, courseId);
  const [enrollments, completed, avg, revenue, certificates] = await Promise.all([
    prisma.enrollment.count({ where: { courseId } }),
    prisma.enrollment.count({ where: { courseId, status: "completed" } }),
    prisma.courseProgress.aggregate({ where: { enrollment: { courseId } }, _avg: { percent: true } }),
    prisma.payment.aggregate({ where: { courseId, status: "paid" }, _sum: { amountCents: true } }),
    prisma.certificate.count({ where: { courseId } }),
  ]);
  return {
    enrollments,
    completed,
    completionRate: enrollments === 0 ? 0 : Math.round((completed / enrollments) * 100),
    averageProgress: Math.round(avg._avg.percent ?? 0),
    revenueCents: revenue._sum.amountCents ?? 0,
    certificates,
  };
}

export async function listCourseEnrollments(actor: Actor, courseId: string) {
  requirePermission(actor, "report:read");
  await ownedCourse(actor, courseId);
  return prisma.enrollment.findMany({
    where: { courseId },
    include: { user: { select: { name: true, email: true, role: true } }, courseProgress: true },
    orderBy: { createdAt: "asc" },
  });
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Reports are exported from the same rows the UI reads, so a CSV can't disagree with a dashboard. */
export async function exportCourseCsv(actor: Actor, courseId: string): Promise<string> {
  const rows = await listCourseEnrollments(actor, courseId);
  const header = "email,name,role,status,progress_percent,completed_at,enrolled_at";
  const body = rows.map((r) =>
    [
      r.user.email,
      r.user.name,
      r.user.role,
      r.status,
      r.courseProgress?.percent ?? 0,
      r.completedAt?.toISOString() ?? "",
      r.createdAt.toISOString(),
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...body].join("\n");
}

/**
 * Bulk import. Creates accounts with one-time temporary passwords that are
 * returned once to the admin — never stored or logged in plain text.
 */
export async function importLearners(
  actor: Actor,
  csvText: string,
  options: { courseId?: string } = {},
): Promise<{ created: number; skipped: number; errors: { line: number; message: string }[]; temporaryPasswords: { email: string; password: string }[] }> {
  requirePermission(actor, "member:manage");
  const parsed = parseLearnerCsv(csvText, ROLES);
  let created = 0;
  let skipped = 0;
  const temporaryPasswords: { email: string; password: string }[] = [];

  for (const row of parsed.rows) {
    const existing = await prisma.user.findUnique({ where: { email: row.email } });
    if (existing) {
      skipped += 1;
      if (existing.orgId !== actor.orgId) parsed.errors.push({ line: 0, message: `Email belongs to another organization: ${row.email}` });
      continue;
    }
    if (row.role === "owner" && actor.role !== "owner") {
      parsed.errors.push({ line: 0, message: `Only an owner can import another owner: ${row.email}` });
      continue;
    }
    const password = `Tmp-${randomBytes(9).toString("base64url")}`;
    const user = await prisma.user.create({
      data: { orgId: actor.orgId, email: row.email, name: row.name, role: row.role, passwordHash: await hashPassword(password) },
    });
    created += 1;
    temporaryPasswords.push({ email: row.email, password });
    if (options.courseId) {
      await prisma.enrollment.upsert({
        where: { userId_courseId: { userId: user.id, courseId: options.courseId } },
        create: { orgId: actor.orgId, userId: user.id, courseId: options.courseId, source: "csv" },
        update: { status: "active", source: "csv" },
      });
    }
  }

  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "members.imported", entity: "user", entityId: actor.orgId, meta: { created, skipped } });
  return { created, skipped, errors: parsed.errors, temporaryPasswords };
}

/** GDPR-style export: every row keyed to the user, in one JSON document. */
export async function exportMyData(actor: Actor) {
  const [user, enrollments, attempts, certificates, notes, posts, payments] = await Promise.all([
    prisma.user.findUnique({ where: { id: actor.id }, select: { id: true, email: true, name: true, role: true, orgId: true, createdAt: true } }),
    prisma.enrollment.findMany({ where: { userId: actor.id }, include: { course: { select: { title: true } }, courseProgress: true } }),
    prisma.attempt.findMany({ where: { userId: actor.id }, select: { id: true, quizId: true, score: true, passed: true, submittedAt: true } }),
    prisma.certificate.findMany({ where: { userId: actor.id } }),
    prisma.note.findMany({ where: { userId: actor.id } }),
    prisma.post.findMany({ where: { userId: actor.id } }),
    prisma.payment.findMany({ where: { userId: actor.id } }),
  ]);
  await prisma.dataRequest.create({ data: { userId: actor.id, type: "export", status: "completed", resolvedAt: new Date() } });
  return { exportedAt: new Date().toISOString(), user, enrollments, attempts, certificates, notes, posts, payments };
}

/** Self-service erasure. The last owner cannot delete the only account that can administer the org. */
export async function eraseMyAccount(actor: Actor, password: string) {
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!user) throw new ServiceError("Account not found.", 404);
  if (!(await verifyPassword(password, user.passwordHash))) throw new ServiceError("Password is incorrect.", 403);
  if (user.role === "owner") {
    const owners = await prisma.user.count({ where: { orgId: user.orgId, role: "owner" } });
    if (owners <= 1) throw new ServiceError("Transfer ownership before deleting the last owner account.", 409);
  }
  await prisma.dataRequest.create({ data: { userId: user.id, type: "delete", status: "completed", resolvedAt: new Date() } });
  await prisma.user.delete({ where: { id: user.id } });
  return { deleted: true };
}

export async function createCohort(actor: Actor, courseId: string, input: { name: string; startsAt?: Date | null; seats?: number }) {
  await ownedCourse(actor, courseId);
  if (!input.name.trim()) throw new ServiceError("A cohort needs a name.", 400);
  return prisma.cohort.create({
    data: { orgId: actor.orgId, courseId, name: input.name.trim(), startsAt: input.startsAt ?? null, seats: Math.max(0, input.seats ?? 0) },
  });
}

export async function listCohorts(actor: Actor, courseId: string) {
  await ownedCourse(actor, courseId);
  return prisma.cohort.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    include: {
      members: { include: { user: { select: { name: true, email: true } } }, orderBy: { id: "asc" } },
      _count: { select: { members: true } },
    },
  });
}

export async function addCohortMember(actor: Actor, cohortId: string, email: string) {
  const cohort = await prisma.cohort.findUnique({ where: { id: cohortId } });
  if (!cohort || !sameOrg(cohort.orgId, actor.orgId)) throw new ServiceError("Cohort not found.", 404);
  await ownedCourse(actor, cohort.courseId);
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || user.orgId !== actor.orgId) throw new ServiceError("No such learner in this organization.", 404);
  const members = await prisma.cohortMember.count({ where: { cohortId } });
  if (cohort.seats > 0 && members >= cohort.seats) throw new ServiceError("This cohort is full.", 409);
  const member = await prisma.cohortMember.upsert({
    where: { cohortId_userId: { cohortId, userId: user.id } },
    create: { cohortId, userId: user.id },
    update: {},
  });
  await prisma.enrollment.upsert({
    where: { userId_courseId: { userId: user.id, courseId: cohort.courseId } },
    create: { orgId: actor.orgId, userId: user.id, courseId: cohort.courseId, source: "cohort" },
    update: { status: "active" },
  });
  return member;
}

export async function postAnnouncement(actor: Actor, courseId: string, input: { title: string; body: string }) {
  await ownedCourse(actor, courseId);
  if (!input.title.trim() || !input.body.trim()) throw new ServiceError("Announcements need a title and body.", 400);
  const announcement = await prisma.announcement.create({
    data: { courseId, title: input.title.trim(), body: input.body.trim() },
  });
  const learners = await prisma.enrollment.findMany({ where: { courseId, status: "active" }, select: { userId: true } });
  for (const learner of learners) {
    await prisma.outbox.create({ data: { type: "announcement.email", payload: toJson({ userId: learner.userId, announcementId: announcement.id }) } });
  }
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "announcement.posted", entity: "announcement", entityId: announcement.id });
  return announcement;
}

export async function listAnnouncements(courseId: string) {
  return prisma.announcement.findMany({ where: { courseId }, orderBy: { createdAt: "desc" } });
}

export async function createDiscussionPost(actor: Actor, lessonId: string, body: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { section: { include: { course: true } } } });
  if (!lesson || !sameOrg(lesson.section.course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);
  const enrolled = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: actor.id, courseId: lesson.section.courseId } },
  });
  if (!enrolled && !canManageCourse(actor.role, actor.id, lesson.section.course.instructorId)) {
    throw new ServiceError("Enroll in this course to join the discussion.", 403);
  }
  if (!body.trim()) throw new ServiceError("A reply cannot be empty.", 400);
  return prisma.post.create({ data: { lessonId, userId: actor.id, body: body.trim().slice(0, 4000) } });
}

export async function listDiscussion(lessonId: string) {
  const posts = await prisma.post.findMany({ where: { lessonId }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
  return posts.map((p) => ({ id: p.id, body: p.body, author: p.user.name, createdAt: p.createdAt }));
}

export async function listAudit(actor: Actor, limit = 100) {
  requirePermission(actor, "report:read");
  return prisma.auditLog.findMany({
    where: { orgId: actor.orgId },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, limit),
    include: { actor: { select: { name: true, email: true } } },
  });
}

import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { coursePercent, isLessonComplete, isReleased, nextLesson, type CompletionRule } from "@/lib/domain/progress";
import { ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";
import { issueCertificateFor } from "./certificates";

export function completionRuleFor(type: string): CompletionRule {
  if (type === "video") return { kind: "view", minPercent: 90 };
  if (type === "quiz") return { kind: "quiz" };
  return { kind: "manual" };
}

function staff(actor: Actor, instructorId: string): boolean {
  return canManageCourse(actor.role, actor.id, instructorId);
}

async function activeEnrollment(actor: Actor, courseId: string) {
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: actor.id, courseId } },
  });
  if (!enrollment) throw new ServiceError("Enroll in this course first.", 403);
  if (enrollment.status === "refunded") throw new ServiceError("Access was revoked by a refund.", 403);
  if (enrollment.expiresAt && enrollment.expiresAt.getTime() < Date.now()) {
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: "expired" } });
    throw new ServiceError("Your access to this course has expired.", 403);
  }
  return enrollment;
}

export async function enroll(actor: Actor, courseId: string, source = "self") {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (course.status !== "published" && !staff(actor, course.instructorId)) throw new ServiceError("This course is not published.", 400);

  if (course.priceCents > 0) {
    const paid = await prisma.payment.findFirst({ where: { userId: actor.id, courseId, status: "paid" } });
    if (!paid) {
      if (process.env.PAYMENTS_ENABLED !== "true") throw new ServiceError("Payments are not configured for this course yet.", 400);
      throw new ServiceError("Buy this course before enrolling.", 402);
    }
  }

  const existing = await prisma.enrollment.findUnique({ where: { userId_courseId: { userId: actor.id, courseId } } });
  if (existing && existing.status === "active") return existing;
  const enrollment = existing
    ? await prisma.enrollment.update({
        where: { id: existing.id },
        data: { status: "active", createdAt: new Date(), completedAt: null, source },
      })
    : await prisma.enrollment.create({
        data: { orgId: course.orgId, userId: actor.id, courseId, source },
      });

  await prisma.outbox.create({ data: { type: "enrollment.welcome", payload: JSON.stringify({ userId: actor.id, courseId }) } });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "enrollment.created", entity: "enrollment", entityId: enrollment.id });
  return enrollment;
}

export async function listMyEnrollments(actor: Actor) {
  const enrollments = await prisma.enrollment.findMany({
    where: { userId: actor.id },
    include: {
      course: { select: { id: true, title: true, slug: true, summary: true, priceCents: true, currency: true } },
      courseProgress: true,
      progress: { select: { lessonId: true, completedAt: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const sections = await prisma.section.findMany({
    where: { courseId: { in: enrollments.map((e) => e.courseId) } },
    select: { id: true, courseId: true, _count: { select: { lessons: true } } },
  });
  const totalByCourse = new Map<string, number>();
  for (const section of sections) {
    totalByCourse.set(section.courseId, (totalByCourse.get(section.courseId) ?? 0) + section._count.lessons);
  }
  return enrollments.map((e) => ({
    ...e,
    percent: e.courseProgress?.percent ?? 0,
    lessonsDone: e.progress.filter((p) => p.completedAt).length,
    lessonsTotal: totalByCourse.get(e.courseId) ?? 0,
  }));
}

export async function getPlayer(actor: Actor, courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      sections: { orderBy: { position: "asc" }, include: { lessons: { orderBy: { position: "asc" }, include: { quiz: true, assignment: true } } } },
    },
  });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);

  const enrollment = await prisma.enrollment.findUnique({ where: { userId_courseId: { userId: actor.id, courseId } } });
  const isStaff = staff(actor, course.instructorId);
  if (!enrollment && !isStaff) throw new ServiceError("Enroll in this course first.", 403);
  if (course.status !== "published" && !isStaff) throw new ServiceError("This course is not published.", 404);

  const progressRows = enrollment
    ? await prisma.lessonProgress.findMany({ where: { enrollmentId: enrollment.id } })
    : [];
  const progressByLesson = new Map(progressRows.map((p) => [p.lessonId, p]));
  const enrolledAt = enrollment?.createdAt ?? new Date(0);
  const now = new Date();

  const sections = course.sections.map((section) => ({
    id: section.id,
    title: section.title,
    lessons: section.lessons.map((lesson) => {
      const released = isStaff || isReleased(lesson.releaseAfterDays, enrolledAt, now);
      const visible = released && (Boolean(enrollment) || lesson.isPreview || isStaff);
      const p = progressByLesson.get(lesson.id);
      return {
        id: lesson.id,
        title: lesson.title,
        type: lesson.type,
        durationMin: lesson.durationMin,
        position: lesson.position,
        isPreview: lesson.isPreview,
        released,
        locked: !visible,
        completed: Boolean(p?.completedAt),
        percent: p?.percent ?? 0,
        content: visible ? lesson.content : "",
        videoUrl: visible ? lesson.videoUrl : null,
        captionsUrl: visible ? lesson.captionsUrl : null,
        embedUrl: visible ? lesson.embedUrl : null,
        quizId: visible ? lesson.quiz?.id ?? null : null,
        assignmentId: visible ? lesson.assignment?.id ?? null : null,
      };
    }),
  }));

  const flat = sections.flatMap((s) => s.lessons);
  const previous = enrollment
    ? (await prisma.courseProgress.findUnique({ where: { enrollmentId: enrollment.id } }))?.percent ?? 0
    : 0;
  const percent = coursePercent(
    flat.map((l) => ({ id: l.id, durationMin: l.durationMin, completed: l.completed })),
    previous,
  );
  const next = nextLesson(flat.map((l) => ({ ...l, completed: l.completed })));

  return {
    course: { id: course.id, title: course.title, summary: course.summary, slug: course.slug, status: course.status },
    enrollment,
    sections,
    percent,
    nextLessonId: next?.id ?? null,
    certificate: enrollment
      ? await prisma.certificate.findFirst({
          where: { userId: actor.id, courseId, revokedAt: null },
          orderBy: { issuedAt: "desc" },
        })
      : null,
  };
}

async function recompute(actor: Actor, courseId: string, enrollmentId: string, lastLessonId?: string) {
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId } },
    select: { id: true, durationMin: true },
  });
  const progress = await prisma.lessonProgress.findMany({ where: { enrollmentId, completedAt: { not: null } } });
  const completed = new Set(progress.map((p) => p.lessonId));
  const previous = (await prisma.courseProgress.findUnique({ where: { enrollmentId } }))?.percent ?? 0;
  const percent = coursePercent(
    lessons.map((l) => ({ id: l.id, durationMin: l.durationMin, completed: completed.has(l.id) })),
    previous,
  );

  await prisma.courseProgress.upsert({
    where: { enrollmentId },
    create: { enrollmentId, percent, lastLessonId: lastLessonId ?? null },
    update: { percent, lastLessonId: lastLessonId ?? undefined, updatedAt: new Date() },
  });

  let certificate = null;
  if (percent >= 100) {
    const enrollment = await prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { status: "completed", completedAt: new Date() },
    });
    certificate = await issueCertificateFor(enrollment.userId, enrollment.courseId);
  }
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "progress.updated",
    entity: "enrollment",
    entityId: enrollmentId,
    meta: { percent },
  });
  return { percent, certificate };
}

export async function completeLesson(
  actor: Actor,
  lessonId: string,
  evidence: { watchedPercent?: number; manual?: boolean; seconds?: number },
) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson) throw new ServiceError("Lesson not found.", 404);
  const course = lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);

  const enrollment = await activeEnrollment(actor, course.id);
  if (!isReleased(lesson.releaseAfterDays, enrollment.createdAt, new Date())) {
    throw new ServiceError("This lesson has not been released yet.", 403);
  }

  const rule = completionRuleFor(lesson.type);
  if (rule.kind === "quiz") throw new ServiceError("This lesson completes by passing its quiz.", 400);
  const done = isLessonComplete(rule, { watchedPercent: evidence.watchedPercent, manual: evidence.manual });
  if (!done) {
    throw new ServiceError(
      rule.kind === "view" ? `Watch at least ${rule.minPercent}% of this lesson to complete it.` : "Open the lesson and mark it complete.",
      400,
    );
  }

  const watched = Math.max(0, Math.min(100, Math.round(evidence.watchedPercent ?? (rule.kind === "manual" ? 100 : 0))));
  const existing = await prisma.lessonProgress.findUnique({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
  });
  await prisma.lessonProgress.upsert({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
    create: {
      enrollmentId: enrollment.id,
      lessonId,
      percent: watched,
      seconds: Math.max(0, Math.round(evidence.seconds ?? 0)),
      completedAt: new Date(),
    },
    update: {
      percent: Math.max(existing?.percent ?? 0, watched),
      seconds: (existing?.seconds ?? 0) + Math.max(0, Math.round(evidence.seconds ?? 0)),
      completedAt: existing?.completedAt ?? new Date(),
      updatedAt: new Date(),
    },
  });

  return recompute(actor, course.id, enrollment.id, lessonId);
}

/** Used when staff grade an assignment: completion is granted to the learner, not the grader. */
export async function completeLessonForUser(userId: string, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { section: true } });
  if (!lesson) throw new ServiceError("Lesson not found.", 404);
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId, courseId: lesson.section.courseId } },
  });
  if (!enrollment) throw new ServiceError("That learner is not enrolled.", 404);
  await prisma.lessonProgress.upsert({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
    create: { enrollmentId: enrollment.id, lessonId, percent: 100, completedAt: new Date() },
    update: { percent: 100, completedAt: new Date(), updatedAt: new Date() },
  });
  const actor: Actor = { id: userId, orgId: enrollment.orgId, email: "", name: "", role: "learner" };
  return recompute(actor, lesson.section.courseId, enrollment.id, lessonId);
}

/** Called only by the assessment service after a passed attempt; not exposed to the client. */
export async function completeQuizLesson(actor: Actor, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { section: true } });
  if (!lesson) throw new ServiceError("Lesson not found.", 404);
  const enrollment = await activeEnrollment(actor, lesson.section.courseId);
  await prisma.lessonProgress.upsert({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
    create: { enrollmentId: enrollment.id, lessonId, percent: 100, completedAt: new Date() },
    update: { percent: 100, completedAt: new Date(), updatedAt: new Date() },
  });
  return recompute(actor, lesson.section.courseId, enrollment.id, lessonId);
}

export async function saveNote(actor: Actor, lessonId: string, body: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { section: { include: { course: true } } } });
  if (!lesson || !sameOrg(lesson.section.course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);
  if (!body.trim()) throw new ServiceError("A note cannot be empty.", 400);
  return prisma.note.upsert({
    where: { userId_lessonId: { userId: actor.id, lessonId } },
    create: { userId: actor.id, lessonId, body: body.trim().slice(0, 10_000) },
    update: { body: body.trim().slice(0, 10_000), updatedAt: new Date() },
  });
}

export async function toggleBookmark(actor: Actor, lessonId: string) {
  const existing = await prisma.bookmark.findUnique({ where: { userId_lessonId: { userId: actor.id, lessonId } } });
  if (existing) {
    await prisma.bookmark.delete({ where: { id: existing.id } });
    return { bookmarked: false };
  }
  await prisma.bookmark.create({ data: { userId: actor.id, lessonId } });
  return { bookmarked: true };
}

export async function getLessonNotes(actor: Actor, lessonId: string) {
  return prisma.note.findUnique({ where: { userId_lessonId: { userId: actor.id, lessonId } } });
}

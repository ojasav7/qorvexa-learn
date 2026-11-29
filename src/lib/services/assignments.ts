import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { applyLatePenalty, weightedGrade, type GradeCategory } from "@/lib/domain/grading";
import { requirePermission, ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";
import { completeLessonForUser } from "./learning";

const DEFAULT_WEIGHTS = { assignments: 60, quizzes: 40 } as const;

async function lessonAndCourse(lessonId: string) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } }, assignment: true },
  });
  if (!lesson) throw new ServiceError("Lesson not found.", 404);
  return lesson;
}

async function learnerEnrollment(userId: string, courseId: string) {
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_courseId: { userId, courseId } } });
  if (!enrollment) throw new ServiceError("Enroll in this course first.", 403);
  if (enrollment.status === "refunded") throw new ServiceError("Access was revoked by a refund.", 403);
  if (enrollment.expiresAt && enrollment.expiresAt.getTime() < Date.now()) {
    throw new ServiceError("Your access to this course has expired.", 403);
  }
  return enrollment;
}

function manageable(actor: Actor, course: { orgId: string; instructorId: string }) {
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId) && actor.role !== "ta") {
    throw new ServiceError("You can only grade your own courses.", 403);
  }
}

export async function createAssignment(
  actor: Actor,
  lessonId: string,
  input: { title: string; instructions?: string; dueAt?: Date | null },
) {
  const lesson = await lessonAndCourse(lessonId);
  manageable(actor, lesson.section.course);
  if (!input.title.trim()) throw new ServiceError("An assignment needs a title.", 400);
  const assignment = await prisma.assignment.upsert({
    where: { lessonId },
    create: {
      lessonId,
      title: input.title.trim(),
      instructions: input.instructions?.trim() ?? "",
      dueAt: input.dueAt ?? null,
    },
    update: { title: input.title.trim(), instructions: input.instructions?.trim() ?? "", dueAt: input.dueAt ?? null },
  });
  if (lesson.type !== "assignment") await prisma.lesson.update({ where: { id: lessonId }, data: { type: "assignment" } });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "assignment.saved", entity: "assignment", entityId: assignment.id });
  return assignment;
}

export async function getAssignmentForLearner(actor: Actor, lessonId: string) {
  const lesson = await lessonAndCourse(lessonId);
  if (!sameOrg(lesson.section.course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);
  if (!lesson.assignment) throw new ServiceError("This lesson has no assignment yet.", 404);
  await learnerEnrollment(actor.id, lesson.section.courseId);
  const submission = await prisma.submission.findUnique({
    where: { assignmentId_userId: { assignmentId: lesson.assignment.id, userId: actor.id } },
  });
  return {
    id: lesson.assignment.id,
    courseId: lesson.section.courseId,
    title: lesson.assignment.title,
    instructions: lesson.assignment.instructions,
    dueAt: lesson.assignment.dueAt,
    submission,
  };
}

export async function submitAssignment(actor: Actor, lessonId: string, input: { content: string; fileUrl?: string | null }) {
  const lesson = await lessonAndCourse(lessonId);
  if (!lesson.assignment) throw new ServiceError("This lesson has no assignment yet.", 404);
  if (!sameOrg(lesson.section.course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);
  await learnerEnrollment(actor.id, lesson.section.courseId);
  if (!input.content.trim() && !input.fileUrl?.trim()) throw new ServiceError("Write an answer or add a file link.", 400);
  if (input.fileUrl && !/^https?:\/\//i.test(input.fileUrl.trim())) {
    throw new ServiceError("File links must start with http:// or https://.", 400);
  }
  const existing = await prisma.submission.findUnique({
    where: { assignmentId_userId: { assignmentId: lesson.assignment.id, userId: actor.id } },
  });
  if (existing?.gradedAt) throw new ServiceError("This submission was already graded and cannot be replaced.", 409);
  const submission = await prisma.submission.upsert({
    where: { assignmentId_userId: { assignmentId: lesson.assignment.id, userId: actor.id } },
    create: {
      assignmentId: lesson.assignment.id,
      userId: actor.id,
      content: input.content.trim().slice(0, 20_000),
      fileUrl: input.fileUrl?.trim() || null,
    },
    update: {
      content: input.content.trim().slice(0, 20_000),
      fileUrl: input.fileUrl?.trim() || null,
      submittedAt: new Date(),
    },
  });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "assignment.submitted", entity: "submission", entityId: submission.id });
  return submission;
}

export async function getAssignmentEditor(actor: Actor, lessonId: string) {
  const lesson = await lessonAndCourse(lessonId);
  manageable(actor, lesson.section.course);
  const submissions = lesson.assignment
    ? await prisma.submission.findMany({
        where: { assignmentId: lesson.assignment.id },
        include: { user: { select: { name: true, email: true } } },
        orderBy: { submittedAt: "asc" },
      })
    : [];
  return {
    courseId: lesson.section.courseId,
    courseTitle: lesson.section.course.title,
    lessonId,
    lessonTitle: lesson.title,
    assignment: lesson.assignment,
    submissions,
  };
}

export async function listSubmissions(actor: Actor, lessonId: string) {
  const lesson = await lessonAndCourse(lessonId);
  manageable(actor, lesson.section.course);
  requirePermission(actor, "grade:write");
  return prisma.submission.findMany({
    where: { assignmentId: lesson.assignment?.id ?? "" },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { submittedAt: "asc" },
  });
}

/**
 * Grading applies the late policy once, records the gradebook row, and grants
 * the learner lesson completion — the grader's own enrollment is irrelevant.
 */
export async function gradeSubmission(
  actor: Actor,
  submissionId: string,
  input: { score: number; maxScore?: number; feedback?: string; latePerDayPercent?: number; lateCapPercent?: number },
) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { assignment: { include: { lesson: { include: { section: { include: { course: true } } } } } }, user: true },
  });
  if (!submission) throw new ServiceError("Submission not found.", 404);
  const course = submission.assignment.lesson.section.course;
  manageable(actor, course);
  requirePermission(actor, "grade:write");

  const maxScore = Math.max(1, Math.round(input.maxScore ?? 100));
  const raw = Math.min(maxScore, Math.max(0, Number(input.score)));
  if (!Number.isFinite(raw)) throw new ServiceError("Score must be a number.", 400);
  const finalScore =
    submission.assignment.dueAt && submission.assignment.dueAt.getTime() < submission.submittedAt.getTime()
      ? applyLatePenalty(
          raw,
          maxScore,
          submission.assignment.dueAt,
          submission.submittedAt,
          input.latePerDayPercent ?? 10,
          input.lateCapPercent ?? 50,
        )
      : raw;

  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: { grade: Math.round(finalScore), feedback: input.feedback?.trim().slice(0, 5_000) || null, gradedAt: new Date() },
  });

  const enrollment = await learnerEnrollment(submission.userId, course.id);
  const label = submission.assignment.title;
  const existing = await prisma.gradeEntry.findFirst({
    where: { enrollmentId: enrollment.id, category: "assignments", label },
  });
  if (existing) await prisma.gradeEntry.update({ where: { id: existing.id }, data: { score: finalScore, maxScore } });
  else
    await prisma.gradeEntry.create({
      data: { enrollmentId: enrollment.id, category: "assignments", label, score: finalScore, maxScore },
    });

  await completeLessonForUser(submission.userId, submission.assignment.lessonId);
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "assignment.graded",
    entity: "submission",
    entityId: submission.id,
    meta: { raw, finalScore, maxScore },
  });
  return updated;
}

export function parseWeights(raw: string): { assignments: number; quizzes: number } {
  if (!raw) return { ...DEFAULT_WEIGHTS };
  try {
    const parsed = JSON.parse(raw) as { assignments?: unknown; quizzes?: unknown };
    const assignments = Number(parsed.assignments);
    const quizzes = Number(parsed.quizzes);
    if (!Number.isFinite(assignments) || !Number.isFinite(quizzes)) return { ...DEFAULT_WEIGHTS };
    if (assignments < 0 || quizzes < 0 || Math.abs(assignments + quizzes - 100) > 0.01) return { ...DEFAULT_WEIGHTS };
    return { assignments, quizzes };
  } catch {
    return { ...DEFAULT_WEIGHTS };
  }
}

export async function getTranscript(actor: Actor, courseId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  const isStaff = canManageCourse(actor.role, actor.id, course.instructorId);
  if (!isStaff) await learnerEnrollment(actor.id, courseId);
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: actor.id, courseId } },
    include: { courseProgress: true, user: { select: { name: true, email: true } } },
  });
  if (!enrollment) throw new ServiceError("Enroll in this course first.", 403);

  const entries = await prisma.gradeEntry.findMany({ where: { enrollmentId: enrollment.id }, orderBy: { createdAt: "asc" } });
  const weights = parseWeights(course.gradeWeights);
  const byCategory = new Map<string, { earned: number; max: number }>();
  for (const entry of entries) {
    const bucket = byCategory.get(entry.category) ?? { earned: 0, max: 0 };
    bucket.earned += entry.score;
    bucket.max += entry.maxScore;
    byCategory.set(entry.category, bucket);
  }
  const categories: GradeCategory[] = [...byCategory.entries()].map(([name, value]) => ({
    name,
    weight: name === "assignments" ? weights.assignments : name === "quizzes" ? weights.quizzes : 0,
    earned: value.earned,
    max: value.max,
  }));
  // Only categories with graded items count; their weights are renormalised so an
  // assignment-only course is not silently capped at 60%.
  const present = categories.filter((c) => c.max > 0);
  const presentWeight = present.reduce((n, c) => n + c.weight, 0);
  const grade = weightedGrade(
    present.map((c) => ({ ...c, weight: presentWeight > 0 ? (c.weight * 100) / presentWeight : 0 })),
  );
  return {
    course: { id: course.id, title: course.title },
    learner: enrollment.user,
    status: enrollment.status,
    progress: enrollment.courseProgress?.percent ?? 0,
    completedAt: enrollment.completedAt,
    entries,
    categories,
    weights,
    finalPercent: entries.length === 0 ? null : grade.percent,
  };
}

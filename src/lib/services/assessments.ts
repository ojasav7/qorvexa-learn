import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { deadlineFor, attemptState, canStartAttempt, seededShuffle } from "@/lib/domain/attempts";
import { gradeAttempt, type AnswerMap, type GradableQuestion, type QuestionKind } from "@/lib/domain/grading";
import { reviewCard, updateMastery, type Grade } from "@/lib/domain/spaced-repetition";
import { parseJson, toJson } from "@/lib/json";
import { requirePermission, ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";
import { completeQuizLesson } from "./learning";

const KINDS: QuestionKind[] = ["single", "multi", "truefalse", "short", "numeric", "essay", "file", "match"];
const CHOICE_KINDS: QuestionKind[] = ["single", "multi", "truefalse", "match"];
const MANUAL_KINDS: QuestionKind[] = ["essay", "file"];

export type QuizSettings = { passPercent?: number; timeLimitMin?: number; maxAttempts?: number; shuffle?: boolean };

/** Clamped once, so the API, the seed and the form cannot disagree about limits. */
function clampQuizSettings(settings: QuizSettings) {
  return {
    passPercent: Math.min(100, Math.max(1, Math.round(settings.passPercent ?? 70))),
    timeLimitMin: Math.min(600, Math.max(1, Math.round(settings.timeLimitMin ?? 15))),
    maxAttempts: Math.min(20, Math.max(1, Math.round(settings.maxAttempts ?? 3))),
    shuffle: settings.shuffle ?? true,
  };
}

export type QuestionInput = {
  prompt: string;
  type: QuestionKind;
  points?: number;
  options?: string[];
  correct: string[];
  explanation?: string;
  tolerance?: number | null;
};

async function manageableLesson(actor: Actor, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { quiz: true, section: { include: { course: true } } } });
  if (!lesson || !sameOrg(lesson.section.course.orgId, actor.orgId)) throw new ServiceError("Lesson not found.", 404);
  if (!canManageCourse(actor.role, actor.id, lesson.section.course.instructorId)) throw new ServiceError("Not your course.", 403);
  return lesson;
}

export async function createQuiz(actor: Actor, lessonId: string, settings: QuizSettings) {
  const lesson = await manageableLesson(actor, lessonId);
  if (lesson.quiz) throw new ServiceError("This lesson already has a quiz.", 409);
  if (lesson.type !== "quiz") await prisma.lesson.update({ where: { id: lessonId }, data: { type: "quiz" } });
  const quiz = await prisma.quiz.create({ data: { lessonId, ...clampQuizSettings(settings) } });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "quiz.created", entity: "quiz", entityId: quiz.id });
  return quiz;
}

/** Update the quiz that already belongs to a lesson; ownership is re-checked here. */
export async function updateQuiz(actor: Actor, lessonId: string, settings: QuizSettings) {
  const lesson = await manageableLesson(actor, lessonId);
  if (!lesson.quiz) throw new ServiceError("This lesson has no quiz yet.", 404);
  const quiz = await prisma.quiz.update({ where: { id: lesson.quiz.id }, data: clampQuizSettings(settings) });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "quiz.updated", entity: "quiz", entityId: quiz.id });
  return quiz;
}

/** Create-or-update, so the builder page has one form for both states. */
export async function saveQuiz(actor: Actor, lessonId: string, settings: QuizSettings) {
  const lesson = await manageableLesson(actor, lessonId);
  return lesson.quiz ? updateQuiz(actor, lessonId, settings) : createQuiz(actor, lessonId, settings);
}

/** Staff view of a quiz: unlike the learner view this includes answer keys. */
export async function getQuizEditor(actor: Actor, lessonId: string) {
  const lesson = await manageableLesson(actor, lessonId);
  const [questions, attemptCount] = await Promise.all([
    lesson.quiz
      ? prisma.question.findMany({ where: { quizId: lesson.quiz.id }, orderBy: { position: "asc" } }).then(questionsOf)
      : Promise.resolve([]),
    lesson.quiz ? prisma.attempt.count({ where: { quizId: lesson.quiz.id } }) : Promise.resolve(0),
  ]);
  return {
    lessonId: lesson.id,
    lessonTitle: lesson.title,
    courseId: lesson.section.courseId,
    courseTitle: lesson.section.course.title,
    quiz: lesson.quiz,
    questions,
    attemptCount,
  };
}

export async function addQuestion(actor: Actor, quizId: string, input: QuestionInput) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, include: { lesson: { include: { section: { include: { course: true } } } } } });
  if (!quiz) throw new ServiceError("Quiz not found.", 404);
  const course = quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Quiz not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId)) throw new ServiceError("Not your course.", 403);

  if (!KINDS.includes(input.type)) throw new ServiceError("Unknown question type.", 400);
  if (!input.prompt.trim()) throw new ServiceError("A question needs a prompt.", 400);
  const correct = Array.isArray(input.correct) ? input.correct : [];
  // Essay and file answers are graded by a human, so they need no answer key.
  if (!MANUAL_KINDS.includes(input.type) && correct.length === 0) throw new ServiceError("A question needs a correct answer.", 400);
  if (CHOICE_KINDS.includes(input.type) && (!input.options || input.options.length < 2)) {
    throw new ServiceError("Choice questions need at least two options.", 400);
  }
  if (input.type === "multi" && correct.length > (input.options?.length ?? 0)) {
    throw new ServiceError("Correct answers must be options.", 400);
  }
  if (["single", "truefalse"].includes(input.type) && correct.length > 1) {
    throw new ServiceError("Single-answer questions take exactly one correct answer.", 400);
  }
  if (input.type === "numeric" && !Number.isFinite(Number(correct[0]))) {
    throw new ServiceError("Numeric questions need a number as the correct answer.", 400);
  }
  const count = await prisma.question.count({ where: { quizId } });
  return prisma.question.create({
    data: {
      quizId,
      prompt: input.prompt.trim(),
      type: input.type,
      points: Math.min(100, Math.max(1, Math.round(input.points ?? 1))),
      options: toJson((input.options ?? []).map((o) => o.trim())),
      correct: toJson(correct.map((c) => c.trim())),
      explanation: input.explanation?.trim() || null,
      tolerance: input.tolerance ?? null,
      position: count,
    },
  });
}

/**
 * Removing a question changes what a past attempt would be graded against, so
 * deletion is only allowed before the first attempt exists.
 */
export async function deleteQuestion(actor: Actor, questionId: string) {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
    include: { quiz: { include: { lesson: { include: { section: { include: { course: true } } } } } } },
  });
  if (!question) throw new ServiceError("Question not found.", 404);
  const course = question.quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Question not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId)) throw new ServiceError("Not your course.", 403);
  if ((await prisma.attempt.count({ where: { quizId: question.quizId } })) > 0) {
    throw new ServiceError("Learners have already attempted this quiz, so its questions are locked.", 409);
  }
  await prisma.question.delete({ where: { id: questionId } });
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "quiz.question_deleted",
    entity: "question",
    entityId: questionId,
    meta: { quizId: question.quizId },
  });
  return { deleted: true };
}

function questionsOf(rows: { id: string; prompt: string; type: string; points: number; options: string; correct: string; explanation: string | null; tolerance: number | null }[]) {
  return rows.map((q) => ({
    ...q,
    type: q.type as QuestionKind,
    options: parseJson<string[]>(q.options, []),
    correct: parseJson<string[]>(q.correct, []),
  }));
}

/**
 * The learner-facing quiz never carries answer keys. Shuffling is seeded by
 * the attempt id, so a reload keeps the same order but two learners differ.
 */
async function learnerQuestions(quizId: string, seed: string, shuffle: boolean) {
  const rows = await prisma.question.findMany({ where: { quizId }, orderBy: { position: "asc" } });
  const safe = questionsOf(rows).map((q) => ({
    id: q.id,
    prompt: q.prompt,
    type: q.type,
    points: q.points,
    options: q.type === "truefalse" ? ["true", "false"] : q.options,
  }));
  if (!shuffle) return safe;
  const numericSeed = Number.parseInt(seed.replace(/[^0-9a-f]/gi, "").slice(0, 8) || "1", 16) || 1;
  return seededShuffle(safe, numericSeed);
}

export async function getLearnerQuiz(actor: Actor, lessonId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { lessonId },
    include: { lesson: { include: { section: { include: { course: true } } } } },
  });
  if (!quiz) throw new ServiceError("This lesson has no quiz yet.", 404);
  const course = quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Quiz not found.", 404);
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_courseId: { userId: actor.id, courseId: course.id } } });
  if (!enrollment && !canManageCourse(actor.role, actor.id, course.instructorId)) {
    throw new ServiceError("Enroll in this course first.", 403);
  }
  const used = await prisma.attempt.count({ where: { quizId: quiz.id, userId: actor.id } });
  return {
    quizId: quiz.id,
    passPercent: quiz.passPercent,
    timeLimitMin: quiz.timeLimitMin,
    maxAttempts: quiz.maxAttempts,
    attemptsUsed: used,
    questions: await learnerQuestions(quiz.id, quiz.id, quiz.shuffle),
  };
}

export async function startAttempt(actor: Actor, lessonId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { lessonId },
    include: { lesson: { include: { section: { include: { course: true } } } }, questions: true },
  });
  if (!quiz) throw new ServiceError("This lesson has no quiz yet.", 404);
  const course = quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Quiz not found.", 404);
  const enrollment = await prisma.enrollment.findUnique({ where: { userId_courseId: { userId: actor.id, courseId: course.id } } });
  if (!enrollment || enrollment.status !== "active") throw new ServiceError("Enroll in this course first.", 403);
  if (quiz.questions.length === 0) throw new ServiceError("This quiz has no questions yet.", 400);

  const used = await prisma.attempt.count({ where: { quizId: quiz.id, userId: actor.id } });
  const policy = canStartAttempt({ used, max: quiz.maxAttempts, now: new Date() });
  if (!policy.allowed) throw new ServiceError(policy.reason ?? "You cannot start this quiz.", 409);

  const startedAt = new Date();
  const attempt = await prisma.attempt.create({
    data: { quizId: quiz.id, userId: actor.id, startedAt, deadlineAt: deadlineFor(startedAt, quiz.timeLimitMin) },
  });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "attempt.started", entity: "attempt", entityId: attempt.id });
  return {
    attemptId: attempt.id,
    deadlineAt: attempt.deadlineAt,
    passPercent: quiz.passPercent,
    questions: await learnerQuestions(quiz.id, attempt.id, quiz.shuffle),
  };
}

export type IntegrityInput = { blurCount?: number; pasteChars?: number; ipChanged?: boolean; multipleSessions?: boolean };

/** Advisory signals only: flagged attempts still grade, but a human sees why. */
export function integritySignal(input: IntegrityInput) {
  const reasons: string[] = [];
  if ((input.blurCount ?? 0) >= 3) reasons.push(`${input.blurCount} tab/window switches`);
  if ((input.pasteChars ?? 0) > 200) reasons.push(`${input.pasteChars} pasted characters`);
  if (input.ipChanged) reasons.push("IP address changed during the attempt");
  if (input.multipleSessions) reasons.push("Attempt open in more than one session");
  return { flagged: reasons.length > 0, reasons };
}

export async function submitAttempt(
  actor: Actor,
  attemptId: string,
  answers: AnswerMap,
  integrity: IntegrityInput = {},
) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: { quiz: { include: { lesson: { include: { section: { include: { course: true } } } }, questions: true } } },
  });
  if (!attempt) throw new ServiceError("Attempt not found.", 404);
  if (attempt.userId !== actor.id) throw new ServiceError("This attempt belongs to another learner.", 403);
  if (attempt.submittedAt) throw new ServiceError("This attempt was already submitted.", 409);
  const course = attempt.quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Attempt not found.", 404);
  if (attemptState(attempt, new Date()) === "expired") throw new ServiceError("Time is up — this attempt can no longer be submitted.", 409);

  const questions: GradableQuestion[] = questionsOf(attempt.quiz.questions);
  const grade = gradeAttempt(questions, answers, { passPercent: attempt.quiz.passPercent });

  const now = new Date();
  const flagged = integritySignal(integrity);
  await prisma.attempt.update({
    where: { id: attempt.id },
    data: {
      submittedAt: now,
      score: Math.round(grade.percent),
      maxScore: 100,
      passed: grade.passed,
      answers: toJson(answers),
      integrity: toJson({ ...integrity, ...flagged }),
    },
  });

  // Spaced repetition: every answered question gets a review card, and the
  // lesson's skills move toward mastery.
  for (const result of grade.perQuestion) {
    if (result.needsManual) continue;
    const existing = await prisma.reviewCard.findUnique({
      where: { userId_questionId: { userId: actor.id, questionId: result.id } },
    });
    const scheduled = reviewCard({
      stability: existing ? 1 : 0,
      difficulty: 5,
      lastReviewedAt: existing?.dueAt ?? null,
      now,
      grade: (result.correct ? 3 : 1) as Grade,
      reps: existing?.reps ?? 0,
      lapses: 0,
    });
    await prisma.reviewCard.upsert({
      where: { userId_questionId: { userId: actor.id, questionId: result.id } },
      create: {
        userId: actor.id,
        questionId: result.id,
        dueAt: scheduled.dueAt,
        intervalDays: scheduled.intervalDays,
        ease: scheduled.difficulty,
        reps: scheduled.reps,
      },
      update: { dueAt: scheduled.dueAt, intervalDays: scheduled.intervalDays, ease: scheduled.difficulty, reps: scheduled.reps },
    });
  }

  const skills = await prisma.lessonSkill.findMany({ where: { lessonId: attempt.quiz.lessonId } });
  for (const skill of skills) {
    const existing = await prisma.mastery.findUnique({ where: { userId_skillId: { userId: actor.id, skillId: skill.skillId } } });
    const next = updateMastery(existing?.score ?? 0, grade.passed, existing?.attempts ?? 0);
    await prisma.mastery.upsert({
      where: { userId_skillId: { userId: actor.id, skillId: skill.skillId } },
      create: { userId: actor.id, skillId: skill.skillId, score: next.score, attempts: 1 },
      update: { score: next.score, attempts: { increment: 1 }, updatedAt: now },
    });
  }

  // The gradebook row keeps the best score for this quiz, so retakes cannot lower it.
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: actor.id, courseId: course.id } },
  });
  if (enrollment) {
    const label = attempt.quiz.lesson.title;
    const existing = await prisma.gradeEntry.findFirst({
      where: { enrollmentId: enrollment.id, category: "quizzes", label },
    });
    const best = Math.max(existing?.score ?? 0, grade.percent);
    if (existing) await prisma.gradeEntry.update({ where: { id: existing.id }, data: { score: best, maxScore: 100 } });
    else await prisma.gradeEntry.create({ data: { enrollmentId: enrollment.id, category: "quizzes", label, score: best, maxScore: 100 } });
  }

  if (grade.passed) await completeQuizLesson(actor, attempt.quiz.lessonId);

  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "attempt.submitted", entity: "attempt", entityId: attempt.id, meta: { percent: grade.percent, flagged: flagged.flagged } });

  return {
    score: grade.percent,
    passed: grade.passed,
    needsManual: grade.needsManual,
    flagged,
    corrections: questions.map((q, i) => ({
      id: q.id,
      prompt: attempt.quiz.questions[i]?.prompt ?? "",
      earned: grade.perQuestion[i]?.earned ?? 0,
      max: q.points,
      correct: q.correct,
      explanation: attempt.quiz.questions[i]?.explanation ?? null,
    })),
  };
}

export async function getAttemptForLearner(actor: Actor, attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: { quiz: { include: { questions: true } } },
  });
  if (!attempt) throw new ServiceError("Attempt not found.", 404);
  if (attempt.userId !== actor.id) throw new ServiceError("This attempt belongs to another learner.", 403);
  const lesson = await prisma.lesson.findUnique({
    where: { id: attempt.quiz.lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson) throw new ServiceError("Attempt not found.", 404);
  const course = lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Attempt not found.", 404);
  return {
    id: attempt.id,
    submittedAt: attempt.submittedAt,
    deadlineAt: attempt.deadlineAt,
    expired: attemptState(attempt, new Date()) === "expired",
    lessonId: attempt.quiz.lessonId,
    courseId: course.id,
    passPercent: attempt.quiz.passPercent,
    questions: await learnerQuestions(attempt.quizId, attempt.id, attempt.quiz.shuffle),
  };
}

async function attemptWithAnswers(actor: Actor, attemptId: string) {
  const attempt = await prisma.attempt.findUnique({
    where: { id: attemptId },
    include: { quiz: { include: { questions: true } } },
  });
  if (!attempt) throw new ServiceError("Attempt not found.", 404);
  if (attempt.userId !== actor.id) throw new ServiceError("This attempt belongs to another learner.", 403);
  return attempt;
}

export async function getAttemptResult(actor: Actor, attemptId: string) {
  const attempt = await attemptWithAnswers(actor, attemptId);
  if (!attempt.submittedAt) return null;
  const questions: GradableQuestion[] = questionsOf(attempt.quiz.questions);
  const answers = parseJson<AnswerMap>(attempt.answers, {});
  const grade = gradeAttempt(questions, answers, { passPercent: attempt.quiz.passPercent });
  return {
    id: attempt.id,
    score: grade.percent,
    passed: grade.passed,
    needsManual: grade.needsManual,
    submittedAt: attempt.submittedAt,
    corrections: questions.map((q, i) => ({
      id: q.id,
      prompt: attempt.quiz.questions[i]?.prompt ?? "",
      earned: grade.perQuestion[i]?.earned ?? 0,
      max: q.points,
      correct: q.correct,
      explanation: attempt.quiz.questions[i]?.explanation ?? null,
    })),
  };
}

export async function listCourseAttempts(actor: Actor, courseId: string) {
  requirePermission(actor, "report:read");
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId) && actor.role !== "ta") throw new ServiceError("Not your course.", 403);
  return prisma.attempt.findMany({
    where: { quiz: { lesson: { section: { courseId } } } },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

import { prisma } from "@/lib/db";
import { sameOrg } from "@/lib/domain/access";
import { gradeQuestion, type AnswerValue, type QuestionKind } from "@/lib/domain/grading";
import { reviewCard, type Grade } from "@/lib/domain/spaced-repetition";
import { parseJson } from "@/lib/json";
import { ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";

/** Only machine-gradable types enter the queue; essays and file work need a human. */
const REVIEWABLE: QuestionKind[] = ["single", "multi", "truefalse", "short", "numeric"];

const cardInclude = {
  question: { include: { quiz: { include: { lesson: { include: { section: { include: { course: true } } } } } } } },
} as const;

/**
 * The adaptive review queue: cards FSRS says are due for this learner, oldest
 * due date first. Answer keys stay out of the payload, exactly like a quiz.
 */
export async function listReviewQueue(actor: Actor, limit = 20) {
  const cards = await prisma.reviewCard.findMany({
    where: { userId: actor.id, dueAt: { lte: new Date() } },
    orderBy: { dueAt: "asc" },
    take: Math.min(50, Math.max(1, limit)),
    include: cardInclude,
  });

  return cards
    .filter((card) => sameOrg(card.question.quiz.lesson.section.course.orgId, actor.orgId))
    .filter((card) => REVIEWABLE.includes(card.question.type as QuestionKind))
    .map((card) => ({
      questionId: card.questionId,
      prompt: card.question.prompt,
      type: card.question.type as QuestionKind,
      options: card.question.type === "truefalse" ? ["true", "false"] : parseJson<string[]>(card.question.options, []),
      courseId: card.question.quiz.lesson.section.courseId,
      courseTitle: card.question.quiz.lesson.section.course.title,
      lessonId: card.question.quiz.lessonId,
      dueAt: card.dueAt,
      reps: card.reps,
    }));
}

/** Grades one review answer and reschedules the card with FSRS. */
export async function answerReviewCard(actor: Actor, questionId: string, answer: AnswerValue) {
  const card = await prisma.reviewCard.findUnique({
    where: { userId_questionId: { userId: actor.id, questionId } },
    include: cardInclude,
  });
  if (!card) throw new ServiceError("No review card for that question.", 404);
  const course = card.question.quiz.lesson.section.course;
  if (!sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Review card not found.", 404);

  const question = card.question;
  const kind = question.type as QuestionKind;
  if (!REVIEWABLE.includes(kind)) throw new ServiceError("This question needs a human to grade it.", 400);

  const correct = parseJson<string[]>(question.correct, []);
  const result = gradeQuestion(
    { id: question.id, type: kind, points: question.points, correct, tolerance: question.tolerance },
    answer,
  );
  const now = new Date();
  const scheduled = reviewCard({
    stability: card.intervalDays,
    difficulty: card.ease,
    lastReviewedAt: card.dueAt,
    now,
    grade: (result.correct ? 3 : 1) as Grade,
    reps: card.reps,
    lapses: 0,
  });
  await prisma.reviewCard.update({
    where: { id: card.id },
    data: {
      dueAt: scheduled.dueAt,
      intervalDays: scheduled.intervalDays,
      ease: scheduled.difficulty,
      reps: scheduled.reps,
    },
  });
  await writeAudit({
    orgId: actor.orgId,
    actorId: actor.id,
    action: "review.answered",
    entity: "question",
    entityId: question.id,
    meta: { correct: result.correct, nextDue: scheduled.dueAt.toISOString() },
  });

  return {
    correct: result.correct,
    correctAnswer: correct,
    explanation: question.explanation,
    nextDueAt: scheduled.dueAt,
  };
}

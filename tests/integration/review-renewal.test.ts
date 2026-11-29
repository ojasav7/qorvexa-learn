import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addLesson, addSection, createCourse, publishCourse } from "@/lib/services/courses";
import { addQuestion, createQuiz, startAttempt, submitAttempt } from "@/lib/services/assessments";
import { enroll } from "@/lib/services/learning";
import { answerReviewCard, listReviewQueue } from "@/lib/services/review";
import { issueCertificateFor, renewCertificate, verifyCertificate } from "@/lib/services/certificates";
import { createUser } from "@/lib/services/accounts";
import { resetDb, seed } from "./helpers";

beforeEach(resetDb);

async function courseWithQuiz() {
  const seeded = await seed();
  const course = await createCourse(seeded.instructor, { title: "Renewable course", certificateValidityMonths: 1 });
  const section = await addSection(seeded.instructor, course.id, "Week 1");
  const quizLesson = await addLesson(seeded.instructor, section.id, { title: "Check", type: "quiz" });
  await publishCourse(seeded.instructor, course.id);
  const quiz = await createQuiz(seeded.instructor, quizLesson.id, { passPercent: 50, maxAttempts: 5 });
  const question = await addQuestion(seeded.instructor, quiz.id, {
    prompt: "Which option is correct?",
    type: "single",
    options: ["A", "B"],
    correct: ["A"],
  });
  await enroll(seeded.learner, course.id);
  return { ...seeded, course, quizLesson, question };
}

describe("adaptive review queue", () => {
  it("queues answered questions without leaking the answer key and reschedules after a review", async () => {
    const { learner, quizLesson, question } = await courseWithQuiz();

    const empty = await listReviewQueue(learner);
    expect(empty).toHaveLength(0);

    const attempt = await startAttempt(learner, quizLesson.id);
    await submitAttempt(learner, attempt.attemptId, { [question.id]: "B" });

    // A fresh answer is scheduled at least a day out, so it is not due yet.
    expect(await listReviewQueue(learner)).toHaveLength(0);
    await prisma.reviewCard.updateMany({
      where: { userId: learner.id, questionId: question.id },
      data: { dueAt: new Date(Date.now() - 1_000) },
    });

    const queue = await listReviewQueue(learner);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.questionId).toBe(question.id);
    expect(queue[0]?.prompt).toBe("Which option is correct?");
    expect(queue[0]?.options).toEqual(["A", "B"]);
    expect(Object.prototype.hasOwnProperty.call(queue[0], "correct")).toBe(false);

    const result = await answerReviewCard(learner, question.id, "A");
    expect(result.correct).toBe(true);
    expect(result.correctAnswer).toEqual(["A"]);
    expect(result.nextDueAt.getTime()).toBeGreaterThan(Date.now());

    expect(await listReviewQueue(learner)).toHaveLength(0);
    const card = await prisma.reviewCard.findUnique({
      where: { userId_questionId: { userId: learner.id, questionId: question.id } },
    });
    expect(card?.reps).toBe(2);
  });

  it("keeps other learners and organizations out and rejects unknown cards", async () => {
    const { owner, learner, other, quizLesson, question } = await courseWithQuiz();
    const attempt = await startAttempt(learner, quizLesson.id);
    await submitAttempt(learner, attempt.attemptId, { [question.id]: "A" });

    const stranger = await createUser(owner, {
      email: `stranger-${Date.now()}@acme.test`,
      name: "Stranger",
      role: "learner",
      password: "Password123!",
    });
    expect(await listReviewQueue(stranger)).toHaveLength(0);
    expect(await listReviewQueue(other)).toHaveLength(0);
    await expect(answerReviewCard(stranger, question.id, "A")).rejects.toMatchObject({ status: 404 });
    await expect(answerReviewCard(learner, "missing-question", "A")).rejects.toMatchObject({ status: 404 });
  });

  it("grades a wrong review as incorrect and brings the card back sooner than a correct one", async () => {
    const { learner, quizLesson, question } = await courseWithQuiz();
    const attempt = await startAttempt(learner, quizLesson.id);
    await submitAttempt(learner, attempt.attemptId, { [question.id]: "A" });

    const wrong = await answerReviewCard(learner, question.id, "B");
    expect(wrong.correct).toBe(false);
    expect(wrong.correctAnswer).toEqual(["A"]);

    const right = await answerReviewCard(learner, question.id, "A");
    expect(right.correct).toBe(true);
    expect(right.nextDueAt.getTime()).toBeGreaterThan(wrong.nextDueAt.getTime());
  });
});

describe("certificate renewal", () => {
  it("issues once per validity window and refuses renewal before expiry", async () => {
    const { learner, course } = await courseWithQuiz();
    const first = await issueCertificateFor(learner.id, course.id);
    const second = await issueCertificateFor(learner.id, course.id);
    expect(second.id).toBe(first.id);
    expect(first.expiresAt).toBeTruthy();

    await expect(renewCertificate(learner, first.id)).rejects.toMatchObject({ status: 409 });
  });

  it("requires a new pass after expiry, then issues a fresh verifiable certificate", async () => {
    const { learner, course, quizLesson, question } = await courseWithQuiz();
    const original = await issueCertificateFor(learner.id, course.id);
    const expiredAt = new Date(Date.now() - 60_000);
    await prisma.certificate.update({ where: { id: original.id }, data: { expiresAt: expiredAt } });

    await expect(renewCertificate(learner, original.id)).rejects.toMatchObject({ status: 409 });

    const attempt = await startAttempt(learner, quizLesson.id);
    const graded = await submitAttempt(learner, attempt.attemptId, { [question.id]: "A" });
    expect(graded.passed).toBe(true);

    const renewed = await renewCertificate(learner, original.id);
    expect(renewed.id).not.toBe(original.id);
    expect(renewed.code).not.toBe(original.code);
    expect(renewed.expiresAt!.getTime()).toBeGreaterThan(Date.now());

    const oldVerification = await verifyCertificate(original.code);
    expect(oldVerification?.valid).toBe(false);
    const newVerification = await verifyCertificate(renewed.code);
    expect(newVerification?.valid).toBe(true);
  });

  it("keeps renewal to the certificate owner and refuses revoked credentials", async () => {
    const { owner, learner, other, course } = await courseWithQuiz();
    const certificate = await issueCertificateFor(learner.id, course.id);
    await prisma.certificate.update({
      where: { id: certificate.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const colleague = await createUser(owner, {
      email: `colleague-${Date.now()}@acme.test`,
      name: "Colleague",
      role: "learner",
      password: "Password123!",
    });
    await expect(renewCertificate(colleague, certificate.id)).rejects.toMatchObject({ status: 403 });
    await expect(renewCertificate(other, certificate.id)).rejects.toMatchObject({ status: 404 });

    await prisma.certificate.update({ where: { id: certificate.id }, data: { revokedAt: new Date() } });
    await expect(renewCertificate(learner, certificate.id)).rejects.toMatchObject({ status: 409 });
  });
});

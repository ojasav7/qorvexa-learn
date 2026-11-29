import { beforeEach, describe, expect, it } from "vitest";
import { addLesson, addSection, createCourse, publishCourse } from "@/lib/services/courses";
import { addQuestion, deleteQuestion, getQuizEditor, saveQuiz, startAttempt, submitAttempt } from "@/lib/services/assessments";
import { enroll } from "@/lib/services/learning";
import { resetDb, seed } from "./helpers";

beforeEach(resetDb);

async function courseWithQuizLesson() {
  const seeded = await seed();
  const course = await createCourse(seeded.instructor, { title: "Quiz authoring", priceCents: 0 });
  const section = await addSection(seeded.instructor, course.id, "Week 1");
  const lesson = await addLesson(seeded.instructor, section.id, { title: "Knowledge check", type: "quiz" });
  await publishCourse(seeded.instructor, course.id);
  return { ...seeded, course, lesson };
}

describe("quiz authoring", () => {
  it("creates a quiz, adds questions and reads them back with answer keys", async () => {
    const { instructor, course, lesson } = await courseWithQuizLesson();

    const before = await getQuizEditor(instructor, lesson.id);
    expect(before.quiz).toBeNull();
    expect(before.questions).toHaveLength(0);
    expect(before.courseId).toBe(course.id);
    expect(before.attemptCount).toBe(0);

    const quiz = await saveQuiz(instructor, lesson.id, {
      passPercent: 80,
      timeLimitMin: 20,
      maxAttempts: 2,
      shuffle: true,
    });
    expect(quiz.passPercent).toBe(80);
    expect(quiz.timeLimitMin).toBe(20);
    expect(quiz.maxAttempts).toBe(2);

    await addQuestion(instructor, quiz.id, {
      prompt: "Which practice skips putaway?",
      type: "single",
      points: 3,
      options: ["Cross-docking", "Cycle counting"],
      correct: ["Cross-docking"],
      explanation: "It flows straight to outbound.",
    });
    await addQuestion(instructor, quiz.id, {
      prompt: "Explain the trade-off.",
      type: "essay",
      correct: [],
    });

    const after = await getQuizEditor(instructor, lesson.id);
    expect(after.quiz?.id).toBe(quiz.id);
    expect(after.questions).toHaveLength(2);
    expect(after.questions[0]?.prompt).toBe("Which practice skips putaway?");
    expect(after.questions[0]?.options).toEqual(["Cross-docking", "Cycle counting"]);
    expect(after.questions[0]?.correct).toEqual(["Cross-docking"]);
    expect(after.questions[0]?.points).toBe(3);
    expect(after.questions[1]?.type).toBe("essay");
    expect(after.questions[1]?.correct).toEqual([]);
  });

  it("updates the existing quiz instead of creating a second one, and clamps settings", async () => {
    const { instructor, lesson } = await courseWithQuizLesson();
    const created = await saveQuiz(instructor, lesson.id, {});
    const updated = await saveQuiz(instructor, lesson.id, {
      passPercent: 500,
      timeLimitMin: 0,
      maxAttempts: 99,
      shuffle: false,
    });

    expect(updated.id).toBe(created.id);
    expect(updated.passPercent).toBe(100);
    expect(updated.timeLimitMin).toBe(1);
    expect(updated.maxAttempts).toBe(20);
    expect(updated.shuffle).toBe(false);

    const editor = await getQuizEditor(instructor, lesson.id);
    expect(editor.quiz?.id).toBe(created.id);
    expect(editor.questions).toHaveLength(0);
  });

  it("rejects incomplete questions but allows manual-only types without an answer key", async () => {
    const { instructor, lesson } = await courseWithQuizLesson();
    const quiz = await saveQuiz(instructor, lesson.id, {});

    await expect(addQuestion(instructor, quiz.id, { prompt: "  ", type: "single", options: ["A", "B"], correct: ["A"] })).rejects.toMatchObject({ status: 400 });
    await expect(addQuestion(instructor, quiz.id, { prompt: "Pick", type: "single", options: ["A", "B"], correct: [] })).rejects.toMatchObject({ status: 400 });
    await expect(addQuestion(instructor, quiz.id, { prompt: "Pick", type: "single", options: ["Only"], correct: ["Only"] })).rejects.toMatchObject({ status: 400 });
    await expect(addQuestion(instructor, quiz.id, { prompt: "Pick", type: "single", options: ["A", "B"], correct: ["A", "B"] })).rejects.toMatchObject({ status: 400 });
    await expect(addQuestion(instructor, quiz.id, { prompt: "How many?", type: "numeric", correct: ["lots"] })).rejects.toMatchObject({ status: 400 });

    const essay = await addQuestion(instructor, quiz.id, { prompt: "Reflect", type: "essay", correct: [] });
    expect(essay.type).toBe("essay");
  });

  it("deletes questions before any attempt and locks them once one exists", async () => {
    const { instructor, learner, course, lesson } = await courseWithQuizLesson();
    const quiz = await saveQuiz(instructor, lesson.id, {});
    const first = await addQuestion(instructor, quiz.id, { prompt: "Temporary", type: "truefalse", options: ["true", "false"], correct: ["true"] });

    await expect(deleteQuestion(instructor, first.id)).resolves.toEqual({ deleted: true });
    await expect(deleteQuestion(instructor, first.id)).rejects.toMatchObject({ status: 404 });

    const kept = await addQuestion(instructor, quiz.id, { prompt: "Kept", type: "truefalse", options: ["true", "false"], correct: ["true"] });
    await enroll(learner, course.id);
    const attempt = await startAttempt(learner, lesson.id);
    await submitAttempt(learner, attempt.attemptId, { [kept.id]: "true" });

    await expect(deleteQuestion(instructor, kept.id)).rejects.toMatchObject({ status: 409 });
    expect((await getQuizEditor(instructor, lesson.id)).attemptCount).toBe(1);
  });

  it("keeps learners and other organizations out of the builder", async () => {
    const { instructor, learner, other, lesson } = await courseWithQuizLesson();

    await expect(getQuizEditor(learner, lesson.id)).rejects.toMatchObject({ status: 403 });
    await expect(getQuizEditor(other, lesson.id)).rejects.toMatchObject({ status: 404 });
    await expect(saveQuiz(learner, lesson.id, {})).rejects.toMatchObject({ status: 403 });
    await expect(saveQuiz(other, lesson.id, {})).rejects.toMatchObject({ status: 404 });
    await expect(getQuizEditor(instructor, lesson.id)).resolves.toBeTruthy();
  });
});

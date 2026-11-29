import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createCourse, addSection, addLesson, publishCourse } from "@/lib/services/courses";
import { enroll } from "@/lib/services/learning";
import {
  createAssignment,
  getAssignmentForLearner,
  gradeSubmission,
  submitAssignment,
  getTranscript,
} from "@/lib/services/assignments";
import { resetDb, seed } from "./helpers";

beforeEach(resetDb);

async function courseWithAssignment(dueAt: Date | null) {
  const { owner, instructor, learner, other } = await seed();
  const course = await createCourse(instructor, { title: "Operations 101", priceCents: 0 });
  const section = await addSection(instructor, course.id, "Week 1");
  const lesson = await addLesson(instructor, section.id, {
    title: "Memo",
    type: "assignment",
    durationMin: 15,
    content: "Write a memo.",
  });
  const assignment = await createAssignment(instructor, lesson.id, {
    title: "Fill-rate memo",
    instructions: "One page.",
    dueAt,
  });
  await publishCourse(instructor, course.id);
  await enroll(learner, course.id);
  return { owner, instructor, learner, other, course, lesson, assignment };
}

describe("assignments end to end", () => {
  it("submits, grades with the late policy, completes the lesson and records the transcript", async () => {
    const { instructor, learner, course, lesson } = await courseWithAssignment(new Date(Date.now() - 60_000));

    const submission = await submitAssignment(learner, lesson.id, { content: "A concise memo." });
    expect(submission.grade).toBeNull();

    const beforeGrade = await getAssignmentForLearner(learner, lesson.id);
    expect(beforeGrade.submission?.content).toBe("A concise memo.");

    const graded = await gradeSubmission(instructor, submission.id, { score: 80, feedback: "Clear." });
    expect(graded.grade).toBe(70); // one day late = 10% of max
    expect(graded.feedback).toBe("Clear.");

    const entry = await prisma.gradeEntry.findFirst({ where: { category: "assignments", label: "Fill-rate memo" } });
    expect(entry?.score).toBe(70);

    const progress = await prisma.lessonProgress.findFirst({ where: { lessonId: lesson.id, completedAt: { not: null } } });
    expect(progress).not.toBeNull();

    const transcript = await getTranscript(learner, course.id);
    expect(transcript.finalPercent).toBe(70);
    expect(transcript.categories[0]?.name).toBe("assignments");
    expect(transcript.entries).toHaveLength(1);
  });

  it("refuses to replace a graded submission, and keeps students out of other orgs", async () => {
    const { instructor, learner, other, lesson, course } = await courseWithAssignment(null);
    const submission = await submitAssignment(learner, lesson.id, { content: "First attempt." });
    await gradeSubmission(instructor, submission.id, { score: 90 });

    await expect(submitAssignment(learner, lesson.id, { content: "Second attempt." })).rejects.toMatchObject({ status: 409 });

    await expect(gradeSubmission(other, submission.id, { score: 100 })).rejects.toBeTruthy();
    await expect(getTranscript(other, course.id)).rejects.toBeTruthy();
    await expect(getAssignmentForLearner(other, lesson.id)).rejects.toBeTruthy();
  });

  it("rejects empty submissions and non-http file links", async () => {
    const { learner, lesson } = await courseWithAssignment(null);
    await expect(submitAssignment(learner, lesson.id, { content: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(submitAssignment(learner, lesson.id, { content: "x", fileUrl: "javascript:alert(1)" })).rejects.toMatchObject({
      status: 400,
    });
  });
});

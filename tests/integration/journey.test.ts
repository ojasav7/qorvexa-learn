import { beforeEach, describe, expect, it } from "vitest";
import { addLesson, addSection, createCourse, getCourseBySlug, publishCourse } from "@/lib/services/courses";
import { addQuestion, createQuiz, startAttempt, submitAttempt } from "@/lib/services/assessments";
import { completeLesson, enroll, getPlayer, listMyEnrollments } from "@/lib/services/learning";
import { courseStats, exportCourseCsv } from "@/lib/services/admin";
import { verifyCertificate } from "@/lib/services/certificates";
import { prisma } from "@/lib/db";
import { resetDb, seed, type Seeded } from "./helpers";

let s: Seeded;

beforeEach(async () => {
  await resetDb();
  s = await seed();
});

async function publishTextCourse() {
  const course = await createCourse(s.instructor, { title: "Supply Chain Fundamentals", summary: "From raw material to customer." });
  const section = await addSection(s.instructor, course.id, "Week one");
  const lesson = await addLesson(s.instructor, section.id, {
    title: "What is a supply chain?",
    type: "text",
    content: "A supply chain moves raw materials to customers. Lead time is the delay between ordering and delivery.",
    durationMin: 20,
  });
  await publishCourse(s.instructor, course.id);
  return { course, section, lesson };
}

describe("author → publish journey", () => {
  it("publishes a course and serves it to the catalog, but never a draft", async () => {
    const { course } = await publishTextCourse();
    const draft = await createCourse(s.instructor, { title: "Unfinished Draft" });

    const publicCourse = await getCourseBySlug(course.slug);
    expect(publicCourse?.title).toBe("Supply Chain Fundamentals");
    expect(publicCourse?.curriculum[0]?.lessons[0]?.title).toBe("What is a supply chain?");

    expect(await getCourseBySlug(draft.slug)).toBeNull();
    const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    expect(stored.status).toBe("published");
    expect(stored.version).toBe(2);
    const snapshot = await prisma.courseVersion.findUnique({
      where: { courseId_version: { courseId: course.id, version: 2 } },
    });
    expect(snapshot?.snapshot).toContain("What is a supply chain?");
  });

  it("refuses to publish a course without lessons, and refuses a learner authoring one", async () => {
    const empty = await createCourse(s.instructor, { title: "Empty Course" });
    await expect(publishCourse(s.instructor, empty.id)).rejects.toThrow(/at least one lesson/);
    await expect(createCourse(s.learner, { title: "Learner Course" })).rejects.toThrow(/permission/);
  });
});

describe("learner → certificate journey", () => {
  it("enrolls, completes every lesson and gets a verifiable certificate", async () => {
    const { course, lesson } = await publishTextCourse();

    const enrollment = await enroll(s.learner, course.id);
    expect(enrollment.status).toBe("active");

    const player = await getPlayer(s.learner, course.id);
    expect(player.percent).toBe(0);
    expect(player.sections[0]?.lessons[0]?.content).toContain("supply chain");

    const result = await completeLesson(s.learner, lesson.id, { manual: true });
    expect(result.percent).toBe(100);
    expect(result.certificate?.code).toHaveLength(32);

    const storedEnrollment = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(storedEnrollment.status).toBe("completed");
    expect(storedEnrollment.completedAt).not.toBeNull();

    const verified = await verifyCertificate(result.certificate?.code ?? "");
    expect(verified?.valid).toBe(true);
    expect(verified?.learnerName).toBe("Lee Learner");
    expect(verified?.courseTitle).toBe("Supply Chain Fundamentals");

    const mine = await listMyEnrollments(s.learner);
    expect(mine[0]?.percent).toBe(100);
  });

  it("does not let an unenrolled learner read the player or mark a lesson complete", async () => {
    const { course, lesson } = await publishTextCourse();
    await expect(getPlayer(s.learner, course.id)).rejects.toThrow(/Enroll/);
    await expect(completeLesson(s.learner, lesson.id, { manual: true })).rejects.toThrow(/Enroll/);
  });

  it("keeps progress monotonic when a lesson is reopened", async () => {
    const { course, lesson } = await publishTextCourse();
    await enroll(s.learner, course.id);
    await completeLesson(s.learner, lesson.id, { manual: true });

    const progress = await prisma.courseProgress.findFirstOrThrow({
      where: { enrollment: { userId: s.learner.id, courseId: course.id } },
    });
    const before = progress.percent;
    await completeLesson(s.learner, lesson.id, { manual: true });
    const after = await prisma.courseProgress.findUniqueOrThrow({ where: { id: progress.id } });
    expect(after.percent).toBeGreaterThanOrEqual(before);
    expect(after.percent).toBe(100);
  });
});

describe("quiz journey", () => {
  async function quizCourse() {
    const course = await createCourse(s.instructor, { title: "Pricing Strategy" });
    const section = await addSection(s.instructor, course.id, "Pricing");
    const lesson = await addLesson(s.instructor, section.id, { title: "Elasticity quiz", type: "quiz", durationMin: 10 });
    const quiz = await createQuiz(s.instructor, lesson.id, { passPercent: 70, timeLimitMin: 10, maxAttempts: 2, shuffle: true });
    await addQuestion(s.instructor, quiz.id, {
      prompt: "What happens to demand when price rises, all else equal?",
      type: "single",
      points: 10,
      options: ["It falls", "It rises", "It stays the same"],
      correct: ["It falls"],
      explanation: "Demand curves slope downward.",
    });
    await addQuestion(s.instructor, quiz.id, {
      prompt: "Select the pricing metrics",
      type: "multi",
      points: 10,
      options: ["Margin", "Elasticity", "Latitude"],
      correct: ["Margin", "Elasticity"],
    });
    await publishCourse(s.instructor, course.id);
    await enroll(s.learner, course.id);
    return { course, lesson, quiz };
  }

  it("never sends answer keys, grades server-side and completes the lesson on a pass", async () => {
    const { course, lesson } = await quizCourse();

    const started = await startAttempt(s.learner, lesson.id);
    expect(started.questions).toHaveLength(2);
    for (const question of started.questions) {
      expect("correct" in question).toBe(false);
      expect("explanation" in question).toBe(false);
    }

    // Questions are shuffled per attempt, so address them by type, not index.
    const single = started.questions.find((q) => q.type === "single")!;
    const multi = started.questions.find((q) => q.type === "multi")!;
    const result = await submitAttempt(
      s.learner,
      started.attemptId,
      { [single.id]: "It falls", [multi.id]: ["Margin", "Elasticity"] },
      { blurCount: 0 },
    );
    expect(result.score).toBe(100);
    expect(result.passed).toBe(true);
    expect(result.corrections.find((c) => c.id === single.id)?.correct).toEqual(["It falls"]);

    const player = await getPlayer(s.learner, course.id);
    expect(player.percent).toBe(100);
    expect(player.certificate).not.toBeNull();
  });

  it("grades a wrong answer as a fail and records the attempt", async () => {
    const { lesson } = await quizCourse();
    const started = await startAttempt(s.learner, lesson.id);
    const result = await submitAttempt(s.learner, started.attemptId, {}, {});
    expect(result.score).toBe(0);
    expect(result.passed).toBe(false);
    const attempt = await prisma.attempt.findUniqueOrThrow({ where: { id: started.attemptId } });
    expect(attempt.submittedAt).not.toBeNull();
  });

  it("enforces the attempt limit and refuses a second submit", async () => {
    const { lesson } = await quizCourse();
    const first = await startAttempt(s.learner, lesson.id);
    await submitAttempt(s.learner, first.attemptId, {}, {});
    await expect(submitAttempt(s.learner, first.attemptId, {}, {})).rejects.toThrow(/already submitted/);

    await startAttempt(s.learner, lesson.id);
    await expect(startAttempt(s.learner, lesson.id)).rejects.toThrow(/No attempts left/);
  });
});

describe("reports and exports", () => {
  it("reports completion, exports CSV from the same rows, and scopes to the course owner", async () => {
    const { course, lesson } = await publishTextCourse();
    await enroll(s.learner, course.id);
    await completeLesson(s.learner, lesson.id, { manual: true });

    const stats = await courseStats(s.instructor, course.id);
    expect(stats.enrollments).toBe(1);
    expect(stats.completed).toBe(1);
    expect(stats.completionRate).toBe(100);
    expect(stats.certificates).toBe(1);

    const csv = await exportCourseCsv(s.instructor, course.id);
    expect(csv.split("\n")[0]).toBe("email,name,role,status,progress_percent,completed_at,enrolled_at");
    expect(csv).toContain(s.learner.email);

    await expect(courseStats(s.owner, course.id)).resolves.toBeTruthy();
  });
});

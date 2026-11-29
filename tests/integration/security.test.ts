import { beforeEach, describe, expect, it } from "vitest";
import { addLesson, addSection, createCourse, publishCourse } from "@/lib/services/courses";
import { addQuestion, createQuiz, startAttempt, submitAttempt } from "@/lib/services/assessments";
import { completeLesson, enroll, getPlayer } from "@/lib/services/learning";
import { importLearners, exportMyData, eraseMyAccount, createCohort, addCohortMember } from "@/lib/services/admin";
import { authenticate, createUser, updateMemberRole } from "@/lib/services/accounts";
import { prisma } from "@/lib/db";
import { resetDb, seed, type Seeded } from "./helpers";

let s: Seeded;

beforeEach(async () => {
  await resetDb();
  s = await seed();
});

async function publishedCourse() {
  const course = await createCourse(s.instructor, { title: "Secure Course" });
  const section = await addSection(s.instructor, course.id, "One");
  const lesson = await addLesson(s.instructor, section.id, { title: "Intro", type: "text", content: "Hello", durationMin: 10 });
  await publishCourse(s.instructor, course.id);
  return { course, lesson };
}

describe("tenancy and RBAC", () => {
  it("returns 404 for another org's course on every learner path", async () => {
    const { course, lesson } = await publishedCourse();
    await expect(getPlayer(s.other, course.id)).rejects.toThrow(/not found/i);
    await expect(completeLesson(s.other, lesson.id, { manual: true })).rejects.toThrow(/not found/i);
    await expect(enroll(s.other, course.id)).rejects.toThrow(/not found/i);
  });

  it("denies an instructor another instructor's course and denies learners admin powers", async () => {
    const { course } = await publishedCourse();
    const second = await createUser(s.owner, {
      email: `second-${Date.now()}@acme.test`,
      name: "Second Teacher",
      role: "instructor",
      password: "Password123!",
    });
    await expect(addSection(second, course.id, "Hijack")).rejects.toThrow(/own courses/);
    await expect(importLearners(s.learner, "email\nx@y.co")).rejects.toThrow(/permission/);
  });

  it("blocks role escalation to owner by a non-owner admin", async () => {
    const admin = await createUser(s.owner, {
      email: `admin-${Date.now()}@acme.test`,
      name: "Admin",
      role: "admin",
      password: "Password123!",
    });
    await expect(updateMemberRole(admin, s.learner.id, "owner")).rejects.toThrow(/owner/);
  });
});

describe("assessment integrity", () => {
  it("rejects a submission after the server deadline even if the client kept the tab open", async () => {
    const course = await createCourse(s.instructor, { title: "Timed" });
    const section = await addSection(s.instructor, course.id, "One");
    const lesson = await addLesson(s.instructor, section.id, { title: "Timed quiz", type: "quiz" });
    const quiz = await createQuiz(s.instructor, lesson.id, { timeLimitMin: 5 });
    await addQuestion(s.instructor, quiz.id, {
      prompt: "2 + 2?",
      type: "single",
      points: 1,
      options: ["3", "4"],
      correct: ["4"],
    });
    await publishCourse(s.instructor, course.id);
    await enroll(s.learner, course.id);

    const started = await startAttempt(s.learner, lesson.id);
    await prisma.attempt.update({ where: { id: started.attemptId }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    await expect(submitAttempt(s.learner, started.attemptId, {}, {})).rejects.toThrow(/Time is up/);
  });

  it("grades but flags an attempt with suspicious signals", async () => {
    const course = await createCourse(s.instructor, { title: "Integrity" });
    const section = await addSection(s.instructor, course.id, "One");
    const lesson = await addLesson(s.instructor, section.id, { title: "Quiz", type: "quiz" });
    const quiz = await createQuiz(s.instructor, lesson.id, {});
    await addQuestion(s.instructor, quiz.id, { prompt: "Pick A", type: "single", points: 1, options: ["A", "B"], correct: ["A"] });
    await publishCourse(s.instructor, course.id);
    await enroll(s.learner, course.id);

    const started = await startAttempt(s.learner, lesson.id);
    const result = await submitAttempt(s.learner, started.attemptId, { [started.questions[0]!.id]: "A" }, {
      blurCount: 5,
      pasteChars: 400,
      multipleSessions: true,
    });
    expect(result.flagged.flagged).toBe(true);
    expect(result.flagged.reasons.length).toBe(3);

    const row = await prisma.attempt.findUniqueOrThrow({ where: { id: started.attemptId } });
    expect(row.integrity).toContain("tab/window switches");
  });
});

describe("bulk import, deletion and cohorts", () => {
  it("imports learners with one-time passwords that actually authenticate", async () => {
    const result = await importLearners(
      s.owner,
      "email,name,role\nnew1@acme.test,New One,learner\nnew2@acme.test,New Two,instructor\nbad-email,Nope,learner\n",
    );
    expect(result.created).toBe(2);
    expect(result.errors).toHaveLength(1);
    expect(result.temporaryPasswords).toHaveLength(2);

    const credentials = result.temporaryPasswords[0]!;
    const actor = await authenticate(credentials.email, credentials.password);
    expect(actor?.email).toBe(credentials.email);
    expect(await authenticate(credentials.email, "wrong-password")).toBeNull();
  });

  it("exports a learner's own data and refuses erasure with the wrong password", async () => {
    const { course, lesson } = await publishedCourse();
    await enroll(s.learner, course.id);
    await completeLesson(s.learner, lesson.id, { manual: true });

    const data = await exportMyData(s.learner);
    expect(data.user?.email).toBe(s.learner.email);
    expect(data.certificates).toHaveLength(1);
    expect(data.enrollments).toHaveLength(1);

    await expect(eraseMyAccount(s.learner, "not-the-password")).rejects.toThrow(/incorrect/);
    expect(await prisma.user.findUnique({ where: { id: s.learner.id } })).not.toBeNull();
  });

  it("enforces cohort seats and enrolls added members", async () => {
    const { course } = await publishedCourse();
    const cohort = await createCohort(s.instructor, course.id, { name: "Autumn", seats: 1 });

    await addCohortMember(s.instructor, cohort.id, s.learner.email);
    const enrolled = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: s.learner.id, courseId: course.id } },
    });
    expect(enrolled?.source).toBe("cohort");

    const other = await createUser(s.owner, {
      email: `late-${Date.now()}@acme.test`,
      name: "Late Learner",
      role: "learner",
      password: "Password123!",
    });
    await expect(addCohortMember(s.instructor, cohort.id, other.email)).rejects.toThrow(/full/);
  });
});

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { authenticate, createSession, createUser, destroySession, registerOrg, ServiceError, updateMemberRole, type Actor } from "@/lib/services/accounts";
import { addLesson, addSection, createCourse, publishCourse, updateCourse } from "@/lib/services/courses";
import { enroll, completeLesson, saveNote, toggleBookmark } from "@/lib/services/learning";
import { addQuestion, deleteQuestion, saveQuiz, startAttempt, submitAttempt, type IntegrityInput } from "@/lib/services/assessments";
import { importLearners, postAnnouncement, eraseMyAccount, createDiscussionPost, createCohort, addCohortMember } from "@/lib/services/admin";
import { createAssignment, gradeSubmission, submitAssignment } from "@/lib/services/assignments";
import { renewCertificate, revokeCertificate } from "@/lib/services/certificates";
import { answerReviewCard } from "@/lib/services/review";
import { clearSessionCookie, currentActor, requireActor, setSessionCookie } from "@/lib/auth-server";
import { isRole } from "@/lib/domain/access";
import { SESSION_COOKIE } from "@/lib/session";
import type { AnswerMap, QuestionKind } from "@/lib/domain/grading";

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function fail(path: string, error: unknown): never {
  const message = error instanceof ServiceError ? error.message : "Something went wrong.";
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

export async function loginAction(formData: FormData): Promise<void> {
  const email = text(formData, "email");
  const password = text(formData, "password");
  const actor = await authenticate(email, password);
  if (!actor) redirect("/login?error=" + encodeURIComponent("Email or password is incorrect."));
  const session = await createSession(actor.id);
  await setSessionCookie(session.token);
  redirect("/dashboard");
}

export async function registerAction(formData: FormData): Promise<void> {
  try {
    const actor = await registerOrg({
      orgName: text(formData, "orgName"),
      orgSlug: text(formData, "orgSlug"),
      name: text(formData, "name"),
      email: text(formData, "email"),
      password: text(formData, "password"),
    });
    const session = await createSession(actor.id);
    await setSessionCookie(session.token);
  } catch (error) {
    fail("/register", error);
  }
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  await destroySession(store.get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  redirect("/");
}

export async function enrollAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  try {
    await enroll(actor, courseId);
  } catch (error) {
    fail(`/courses/${text(formData, "slug") || ""}`, error);
  }
  revalidatePath("/dashboard");
  redirect(`/learn/${courseId}`);
}

export async function completeLessonAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const watched = Number(text(formData, "watchedPercent")) || undefined;
  try {
    await completeLesson(actor, lessonId, { watchedPercent: watched, manual: true });
  } catch (error) {
    fail(`/learn/${courseId}/lessons/${lessonId}`, error);
  }
  revalidatePath(`/learn/${courseId}`);
  redirect(`/learn/${courseId}/lessons/${lessonId}?done=1`);
}

export async function saveNoteAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  try {
    await saveNote(actor, lessonId, text(formData, "body"));
  } catch (error) {
    fail(`/learn/${courseId}/lessons/${lessonId}`, error);
  }
  redirect(`/learn/${courseId}/lessons/${lessonId}?note=1`);
}

export async function bookmarkAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  await toggleBookmark(actor, lessonId);
  redirect(`/learn/${courseId}/lessons/${lessonId}`);
}

export async function startQuizAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  try {
    const attempt = await startAttempt(actor, lessonId);
    redirect(`/learn/${courseId}/quiz/${lessonId}/attempt/${attempt.attemptId}`);
  } catch (error) {
    fail(`/learn/${courseId}/quiz/${lessonId}`, error);
  }
}

export async function submitQuizAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const attemptId = text(formData, "attemptId");
  const answers: AnswerMap = {};
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("answer:") || typeof value !== "string") continue;
    const id = key.slice("answer:".length);
    const current = answers[id];
    if (current === undefined) answers[id] = value;
    else if (Array.isArray(current)) current.push(value);
    else answers[id] = [String(current), value];
  }
  const integrity: IntegrityInput = {
    blurCount: Number(text(formData, "blurCount")) || 0,
  };
  try {
    await submitAttempt(actor, attemptId, answers, integrity);
  } catch (error) {
    fail(`/learn/${courseId}/quiz/${lessonId}/attempt/${attemptId}`, error);
  }
  redirect(`/learn/${courseId}/quiz/${lessonId}/result/${attemptId}`);
}

export async function createCourseAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  let courseId = "";
  try {
    const course = await createCourse(actor, {
      title: text(formData, "title"),
      summary: text(formData, "summary"),
      description: text(formData, "description"),
      priceCents: Math.round(Number(text(formData, "price") || 0) * 100),
      certificateValidityMonths: Number(text(formData, "validityMonths")) || undefined,
    });
    courseId = course.id;
  } catch (error) {
    fail("/admin/courses/new", error);
  }
  redirect(`/admin/courses/${courseId}`);
}

export async function updateCourseAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const path = `/admin/courses/${courseId}`;
  const assignments = Number(text(formData, "assignmentWeight"));
  const quizzes = Number(text(formData, "quizWeight"));
  const gradeWeights =
    text(formData, "assignmentWeight") !== "" && text(formData, "quizWeight") !== "" && Number.isFinite(assignments) && Number.isFinite(quizzes)
      ? JSON.stringify({ assignments, quizzes })
      : undefined;
  try {
    await updateCourse(actor, courseId, {
      title: text(formData, "title"),
      summary: text(formData, "summary"),
      description: text(formData, "description"),
      priceCents: Math.round(Number(text(formData, "price") || 0) * 100),
      certificateValidityMonths: Number(text(formData, "validityMonths")) || null,
      ...(gradeWeights ? { gradeWeights } : {}),
    });
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?saved=1`);
}

export async function addSectionAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  try {
    await addSection(actor, courseId, text(formData, "title"));
  } catch (error) {
    fail(`/admin/courses/${courseId}`, error);
  }
  revalidatePath(`/admin/courses/${courseId}`);
  redirect(`/admin/courses/${courseId}`);
}

export async function addLessonAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const sectionId = text(formData, "sectionId");
  try {
    await addLesson(actor, sectionId, {
      title: text(formData, "title"),
      type: text(formData, "type") as "text",
      content: text(formData, "content"),
      videoUrl: text(formData, "videoUrl") || null,
      captionsUrl: text(formData, "captionsUrl") || null,
      embedUrl: text(formData, "embedUrl") || null,
      durationMin: Number(text(formData, "durationMin")) || 5,
      releaseAfterDays: Number(text(formData, "releaseAfterDays")) || null,
      isPreview: text(formData, "isPreview") === "on",
    });
  } catch (error) {
    fail(`/admin/courses/${courseId}`, error);
  }
  revalidatePath(`/admin/courses/${courseId}`);
  redirect(`/admin/courses/${courseId}`);
}

export async function publishCourseAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  try {
    await publishCourse(actor, courseId);
  } catch (error) {
    fail(`/admin/courses/${courseId}`, error);
  }
  revalidatePath(`/admin/courses/${courseId}`);
  redirect(`/admin/courses/${courseId}?published=1`);
}

export async function saveQuizAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const path = `/admin/courses/${courseId}/quiz/${lessonId}`;
  const number = (key: string) => {
    const raw = text(formData, key);
    return raw === "" ? undefined : Number(raw);
  };
  try {
    await saveQuiz(actor, lessonId, {
      passPercent: number("passPercent"),
      timeLimitMin: number("timeLimitMin"),
      maxAttempts: number("maxAttempts"),
      shuffle: text(formData, "shuffle") === "on",
    });
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?saved=1`);
}

export async function addQuestionAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const quizId = text(formData, "quizId");
  const path = `/admin/courses/${courseId}/quiz/${lessonId}`;
  const lines = (key: string) =>
    text(formData, key)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  try {
    await addQuestion(actor, quizId, {
      prompt: text(formData, "prompt"),
      type: text(formData, "type") as QuestionKind,
      points: Number(text(formData, "points")) || 1,
      options: lines("options"),
      correct: lines("correct"),
      explanation: text(formData, "explanation") || undefined,
      tolerance: text(formData, "tolerance") === "" ? null : Number(text(formData, "tolerance")),
    });
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?added=1`);
}

export async function deleteQuestionAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const path = `/admin/courses/${courseId}/quiz/${lessonId}`;
  try {
    await deleteQuestion(actor, text(formData, "questionId"));
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?deleted=1`);
}

export async function createCohortAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const path = `/admin/courses/${courseId}/cohorts`;
  const startsAt = text(formData, "startsAt");
  try {
    await createCohort(actor, courseId, {
      name: text(formData, "name"),
      seats: Number(text(formData, "seats")) || 0,
      startsAt: startsAt ? new Date(startsAt) : null,
    });
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?created=1`);
}

export async function addCohortMemberAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const path = `/admin/courses/${courseId}/cohorts`;
  try {
    await addCohortMember(actor, text(formData, "cohortId"), text(formData, "email"));
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?added=1`);
}

export async function createMemberAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const role = text(formData, "role");
  try {
    if (!isRole(role)) throw new ServiceError("Choose a valid role.", 400);
    await createUser(actor, {
      email: text(formData, "email"),
      name: text(formData, "name"),
      role,
      password: text(formData, "password"),
    });
  } catch (error) {
    fail("/admin/team", error);
  }
  revalidatePath("/admin/team");
  redirect("/admin/team?created=1");
}

export async function updateMemberRoleAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const role = text(formData, "role");
  try {
    if (!isRole(role)) throw new ServiceError("Choose a valid role.", 400);
    await updateMemberRole(actor, text(formData, "userId"), role);
  } catch (error) {
    fail("/admin/team", error);
  }
  revalidatePath("/admin/team");
  redirect("/admin/team?saved=1");
}

export async function importLearnersAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  try {
    const result = await importLearners(actor, text(formData, "csv"), { courseId: courseId || undefined });
    revalidatePath(`/admin/courses/${courseId}`);
    redirect(`/admin/courses/${courseId}?imported=${result.created}&skipped=${result.skipped}`);
  } catch (error) {
    fail(`/admin/courses/${courseId}`, error);
  }
}

export async function announceAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  try {
    await postAnnouncement(actor, courseId, { title: text(formData, "title"), body: text(formData, "body") });
  } catch (error) {
    fail(`/admin/courses/${courseId}`, error);
  }
  revalidatePath(`/admin/courses/${courseId}`);
  redirect(`/admin/courses/${courseId}?announced=1`);
}

export async function submitAssignmentAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  try {
    await submitAssignment(actor, lessonId, { content: text(formData, "content"), fileUrl: text(formData, "fileUrl") || null });
  } catch (error) {
    fail(`/learn/${courseId}/lessons/${lessonId}`, error);
  }
  redirect(`/learn/${courseId}/lessons/${lessonId}?submitted=1`);
}

export async function saveAssignmentAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  const due = text(formData, "dueAt");
  try {
    await createAssignment(actor, lessonId, {
      title: text(formData, "title"),
      instructions: text(formData, "instructions"),
      dueAt: due ? new Date(due) : null,
    });
  } catch (error) {
    fail(`/admin/courses/${courseId}/assignments/${lessonId}`, error);
  }
  redirect(`/admin/courses/${courseId}/assignments/${lessonId}?saved=1`);
}

export async function gradeSubmissionAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  try {
    await gradeSubmission(actor, text(formData, "submissionId"), {
      score: Number(text(formData, "score")),
      maxScore: Number(text(formData, "maxScore")) || 100,
      feedback: text(formData, "feedback"),
    });
  } catch (error) {
    fail(`/admin/courses/${courseId}/assignments/${lessonId}`, error);
  }
  redirect(`/admin/courses/${courseId}/assignments/${lessonId}?graded=1`);
}

export async function discussionAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const lessonId = text(formData, "lessonId");
  try {
    await createDiscussionPost(actor, lessonId, text(formData, "body"));
  } catch (error) {
    fail(`/learn/${courseId}/lessons/${lessonId}`, error);
  }
  redirect(`/learn/${courseId}/lessons/${lessonId}#discussion`);
}

export async function eraseAccountAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  try {
    await eraseMyAccount(actor, text(formData, "password"));
  } catch (error) {
    fail("/dashboard", error);
  }
  await logoutAction();
}

export async function answerReviewAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const questionId = text(formData, "questionId");
  const values = formData
    .getAll(`answer:${questionId}`)
    .filter((value): value is string => typeof value === "string");
  const answer = values.length > 1 ? values : (values[0] ?? "");
  let correct = false;
  try {
    const result = await answerReviewCard(actor, questionId, answer);
    correct = result.correct;
  } catch (error) {
    fail("/review", error);
  }
  revalidatePath("/review");
  redirect(`/review?answered=${correct ? "1" : "0"}`);
}

export async function renewCertificateAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  try {
    await renewCertificate(actor, text(formData, "certificateId"));
  } catch (error) {
    fail("/dashboard", error);
  }
  revalidatePath("/dashboard");
  redirect("/dashboard?renewed=1");
}

export async function revokeCertificateAction(formData: FormData): Promise<void> {
  const actor = await requireActor();
  const courseId = text(formData, "courseId");
  const path = `/admin/courses/${courseId}/certificates`;
  try {
    await revokeCertificate(actor, text(formData, "certificateId"), text(formData, "reason"));
  } catch (error) {
    fail(path, error);
  }
  revalidatePath(path);
  redirect(`${path}?revoked=1`);
}

export async function noopAction(): Promise<void> {
  const actor: Actor | null = await currentActor();
  void actor;
}

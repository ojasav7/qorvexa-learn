import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { isPublicHttpUrl } from "@/lib/domain/urls";
import { toJson } from "@/lib/json";
import { requirePermission, ServiceError, type Actor } from "./accounts";
import { writeAudit } from "./audit";

export const LESSON_TYPES = ["text", "video", "audio", "pdf", "embed", "quiz", "assignment", "live"] as const;
export type LessonType = (typeof LESSON_TYPES)[number];

export type LessonInput = {
  title: string;
  type: LessonType;
  content?: string;
  videoUrl?: string | null;
  captionsUrl?: string | null;
  embedUrl?: string | null;
  durationMin?: number;
  position?: number;
  releaseAfterDays?: number | null;
  isPreview?: boolean;
};

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function uniqueSlug(orgId: string, base: string): Promise<string> {
  const root = slugify(base) || "course";
  let slug = root;
  let n = 1;
  while (await prisma.course.findUnique({ where: { orgId_slug: { orgId, slug } } })) {
    n += 1;
    slug = `${root}-${n}`;
  }
  return slug;
}

async function loadManageableCourse(actor: Actor, courseId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId)) {
    throw new ServiceError("You can only manage your own courses.", 403);
  }
  return course;
}

export async function createCourse(
  actor: Actor,
  input: { title: string; summary?: string; description?: string; priceCents?: number; currency?: string; certificateValidityMonths?: number },
) {
  requirePermission(actor, "course:create");
  const title = input.title.trim();
  if (title.length < 3) throw new ServiceError("A course title needs at least 3 characters.", 400);
  const price = Math.max(0, Math.round(input.priceCents ?? 0));
  const course = await prisma.course.create({
    data: {
      orgId: actor.orgId,
      instructorId: actor.id,
      slug: await uniqueSlug(actor.orgId, title),
      title,
      summary: input.summary?.trim() ?? "",
      description: input.description?.trim() ?? "",
      priceCents: price,
      currency: (input.currency ?? "USD").toUpperCase().slice(0, 3),
      certificateValidityMonths: input.certificateValidityMonths ?? null,
    },
  });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "course.created", entity: "course", entityId: course.id });
  return course;
}

export async function updateCourse(
  actor: Actor,
  courseId: string,
  patch: {
    title?: string;
    summary?: string;
    description?: string;
    priceCents?: number;
    currency?: string;
    certificateValidityMonths?: number | null;
    gradeWeights?: string;
  },
) {
  await loadManageableCourse(actor, courseId);
  const data: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.title !== undefined) {
    if (patch.title.trim().length < 3) throw new ServiceError("A course title needs at least 3 characters.", 400);
    data.title = patch.title.trim();
  }
  if (patch.summary !== undefined) data.summary = patch.summary.trim();
  if (patch.description !== undefined) data.description = patch.description.trim();
  if (patch.priceCents !== undefined) data.priceCents = Math.max(0, Math.round(patch.priceCents));
  if (patch.currency !== undefined) data.currency = patch.currency.toUpperCase().slice(0, 3);
  if (patch.certificateValidityMonths !== undefined) data.certificateValidityMonths = patch.certificateValidityMonths;
  if (patch.gradeWeights !== undefined) {
    let parsed: { assignments?: unknown; quizzes?: unknown };
    try {
      parsed = JSON.parse(patch.gradeWeights) as typeof parsed;
    } catch {
      throw new ServiceError("Grade weights must be valid JSON.", 400);
    }
    const assignments = Number(parsed.assignments);
    const quizzes = Number(parsed.quizzes);
    if (!Number.isFinite(assignments) || !Number.isFinite(quizzes) || assignments < 0 || quizzes < 0 || Math.abs(assignments + quizzes - 100) > 0.01) {
      throw new ServiceError("Grade weights must be non-negative and add up to 100.", 400);
    }
    data.gradeWeights = JSON.stringify({ assignments, quizzes });
  }
  const course = await prisma.course.update({ where: { id: courseId }, data });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "course.updated", entity: "course", entityId: courseId });
  return course;
}

export async function addSection(actor: Actor, courseId: string, title: string, position?: number) {
  await loadManageableCourse(actor, courseId);
  if (!title.trim()) throw new ServiceError("A section needs a title.", 400);
  const count = await prisma.section.count({ where: { courseId } });
  return prisma.section.create({ data: { courseId, title: title.trim(), position: position ?? count } });
}

export async function addLesson(actor: Actor, sectionId: string, input: LessonInput) {
  const section = await prisma.section.findUnique({ where: { id: sectionId } });
  if (!section) throw new ServiceError("Section not found.", 404);
  await loadManageableCourse(actor, section.courseId);
  if (!LESSON_TYPES.includes(input.type)) throw new ServiceError("Unknown lesson type.", 400);
  if (!input.title.trim()) throw new ServiceError("A lesson needs a title.", 400);
  if (input.type === "video" && !input.videoUrl?.trim()) throw new ServiceError("A video lesson needs a video URL.", 400);
  if (input.type === "embed" && !input.embedUrl?.trim()) throw new ServiceError("An embed lesson needs an embed URL.", 400);
  if (input.type === "embed" && !isPublicHttpUrl(input.embedUrl ?? "")) {
    throw new ServiceError("Embed URLs must be public http(s) addresses — private networks are blocked.", 400);
  }
  if (input.videoUrl && !/^https?:\/\//i.test(input.videoUrl.trim())) {
    throw new ServiceError("Media URLs must start with http:// or https://.", 400);
  }
  const count = await prisma.lesson.count({ where: { sectionId } });
  const lesson = await prisma.lesson.create({
    data: {
      sectionId,
      title: input.title.trim(),
      type: input.type,
      content: input.content ?? "",
      videoUrl: input.videoUrl ?? null,
      captionsUrl: input.captionsUrl ?? null,
      embedUrl: input.embedUrl ?? null,
      durationMin: Math.min(600, Math.max(1, Math.round(input.durationMin ?? 5))),
      position: input.position ?? count,
      releaseAfterDays: input.releaseAfterDays ?? null,
      isPreview: input.isPreview ?? false,
    },
  });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "lesson.created", entity: "lesson", entityId: lesson.id, meta: { courseId: section.courseId } });
  return lesson;
}

/** Publishing snapshots the curriculum and bumps the version — edits after this do not alter the published record. */
export async function publishCourse(actor: Actor, courseId: string) {
  const course = await loadManageableCourse(actor, courseId);
  const sections = await prisma.section.findMany({
    where: { courseId },
    orderBy: { position: "asc" },
    include: { lessons: { orderBy: { position: "asc" } } },
  });
  const lessonCount = sections.reduce((n, s) => n + s.lessons.length, 0);
  if (lessonCount === 0) throw new ServiceError("Add at least one lesson before publishing.", 400);

  const version = course.version + 1;
  const [updated] = await prisma.$transaction([
    prisma.course.update({ where: { id: courseId }, data: { status: "published", version, updatedAt: new Date() } }),
    prisma.courseVersion.create({ data: { courseId, version, snapshot: toJson({ course: { title: course.title, summary: course.summary }, sections }) } }),
  ]);
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "course.published", entity: "course", entityId: courseId, meta: { version } });
  return updated;
}

export async function archiveCourse(actor: Actor, courseId: string) {
  await loadManageableCourse(actor, courseId);
  const course = await prisma.course.update({ where: { id: courseId }, data: { status: "archived", updatedAt: new Date() } });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "course.archived", entity: "course", entityId: courseId });
  return course;
}

export async function getCurriculum(courseId: string) {
  return prisma.section.findMany({
    where: { courseId },
    orderBy: { position: "asc" },
    include: {
      lessons: {
        orderBy: { position: "asc" },
        include: { quiz: { select: { id: true, passPercent: true, timeLimitMin: true } }, assignment: { select: { id: true, title: true, dueAt: true } } },
      },
    },
  });
}

export async function listPublishedCourses(options: { q?: string } = {}) {
  const q = options.q?.trim();
  const courses = await prisma.course.findMany({
    where: { status: "published", ...(q ? { OR: [{ title: { contains: q } }, { summary: { contains: q } }] } : {}) },
    orderBy: { updatedAt: "desc" },
    include: {
      org: { select: { name: true, slug: true } },
      sections: { select: { lessons: { select: { durationMin: true } } } },
      _count: { select: { enrollments: true } },
    },
    take: 60,
  });
  return courses.map((course) => ({
    id: course.id,
    slug: course.slug,
    title: course.title,
    summary: course.summary,
    priceCents: course.priceCents,
    currency: course.currency,
    orgName: course.org.name,
    lessons: course.sections.reduce((n, s) => n + s.lessons.length, 0),
    minutes: course.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.durationMin, 0), 0),
    learners: course._count.enrollments,
  }));
}

export async function getCourseBySlug(slug: string, orgSlug?: string) {
  const course = await prisma.course.findFirst({
    where: { slug, ...(orgSlug ? { org: { slug: orgSlug } } : {}) },
    include: { org: true },
  });
  if (!course) return null;
  if (course.status !== "published") return null;
  return { ...course, curriculum: await getCurriculum(course.id) };
}

export async function getEditorCourse(actor: Actor, courseId: string) {
  const course = await loadManageableCourse(actor, courseId);
  return { ...course, curriculum: await getCurriculum(course.id) };
}

export async function listEditableCourses(actor: Actor) {
  requirePermission(actor, "course:update");
  return prisma.course.findMany({
    where: { orgId: actor.orgId, ...(actor.role === "instructor" ? { instructorId: actor.id } : {}) },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { enrollments: true } }, sections: { select: { lessons: { select: { id: true } } } } },
  });
}

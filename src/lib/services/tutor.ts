import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { answerFromCourse, type Chunk } from "@/lib/domain/tutor";
import { ServiceError, type Actor } from "./accounts";

const DAILY_LIMIT = 40;

async function buildChunks(courseId: string): Promise<Chunk[]> {
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId }, type: { in: ["text", "video", "audio", "pdf", "embed", "live"] } },
    select: { id: true, title: true, content: true },
    orderBy: { position: "asc" },
  });
  return lessons
    .flatMap((lesson) =>
      lesson.content
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.trim())
        .filter((paragraph) => paragraph.length > 40)
        .map((paragraph, index) => ({
          id: `${lesson.id}-${index}`,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          text: paragraph,
        })),
    )
    .slice(0, 500);
}

/**
 * Grounded, credential-free tutor. Usage is metered per user per UTC day so a
 * course cannot be used as a free general-purpose chatbot, and it refuses
 * rather than answering from outside the course content.
 */
export async function askTutor(actor: Actor, courseId: string, question: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  const enrolled = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: actor.id, courseId } },
  });
  if (!enrolled && !canManageCourse(actor.role, actor.id, course.instructorId)) {
    throw new ServiceError("Enroll in this course to use its tutor.", 403);
  }
  if (process.env.AI_TUTOR_ENABLED === "false") throw new ServiceError("The course tutor is disabled.", 403);
  if (question.trim().length < 4) throw new ServiceError("Ask a question about the course.", 400);

  const day = new Date().toISOString().slice(0, 10);
  const usage = await prisma.tutorUsage.upsert({
    where: { userId_day: { userId: actor.id, day } },
    create: { userId: actor.id, day, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (usage.count > DAILY_LIMIT) throw new ServiceError("Daily tutor limit reached. Try again tomorrow.", 429);

  const chunks = await buildChunks(courseId);
  if (chunks.length === 0) {
    return { refused: true, reason: "This course has no readable content for the tutor yet.", answer: "", citations: [], remaining: DAILY_LIMIT - usage.count };
  }
  const result = answerFromCourse(question, chunks);
  return { ...result, remaining: Math.max(0, DAILY_LIMIT - usage.count) };
}

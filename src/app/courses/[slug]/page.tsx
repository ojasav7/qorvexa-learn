import Link from "next/link";
import { notFound } from "next/navigation";
import { getCourseBySlug } from "@/lib/services/courses";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/auth-server";
import { formatMinor } from "@/lib/domain/money";
import { enrollAction } from "@/app/actions";
import { badge, button, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";

export default async function CourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { slug } = await params;
  const { error } = await searchParams;
  const course = await getCourseBySlug(slug);
  if (!course) notFound();

  const actor = await currentActor();
  const enrollment = actor
    ? await prisma.enrollment.findUnique({ where: { userId_courseId: { userId: actor.id, courseId: course.id } } })
    : null;

  return (
    <article className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <header className="space-y-3">
          <p className={badge}>{course.org.name}</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{course.title}</h1>
          <p className="text-lg text-muted">{course.summary}</p>
          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </p>
          )}
        </header>

        {course.description && <p className="whitespace-pre-wrap text-ink">{course.description}</p>}

        <section aria-labelledby="curriculum" className="space-y-4">
          <h2 id="curriculum" className="text-xl font-bold">
            Curriculum
          </h2>
          <ol className="space-y-3">
            {course.curriculum.map((section) => (
              <li key={section.id} className={card}>
                <h3 className="font-bold">{section.title}</h3>
                <ul className="mt-2 divide-y divide-line">
                  {section.lessons.map((lesson) => (
                    <li key={lesson.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span>
                        {lesson.title}
                        {lesson.isPreview && <span className="ml-2 text-xs font-semibold text-accent">preview</span>}
                      </span>
                      <span className={muted}>
                        {lesson.type} · {lesson.durationMin} min
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <aside className={`${card} h-fit space-y-4 lg:sticky lg:top-6`}>
        <p className="text-2xl font-black">
          {course.priceCents === 0 ? "Free" : formatMinor(course.priceCents, course.currency)}
        </p>
        <p className={muted}>
          {course.curriculum.reduce((n, s) => n + s.lessons.length, 0)} lessons ·{" "}
          {course.curriculum.reduce((n, s) => n + s.lessons.reduce((m, l) => m + l.durationMin, 0), 0)} minutes
        </p>
        {!actor ? (
          <Link href="/login" className={button}>
            Sign in to enroll
          </Link>
        ) : enrollment ? (
          <Link href={`/learn/${course.id}`} className={button}>
            Continue learning
          </Link>
        ) : (
          <form action={enrollAction} className="space-y-2">
            <input type="hidden" name="courseId" value={course.id} />
            <input type="hidden" name="slug" value={course.slug} />
            <button type="submit" className={`${button} w-full`}>
              Enroll now
            </button>
            <p className="text-xs text-muted">Progress is saved per lesson. You can resume on any device.</p>
          </form>
        )}
        <ul className="space-y-1 text-sm text-muted">
          <li>✓ Certificate on completion</li>
          <li>✓ Server-timed quizzes</li>
          <li>✓ Notes and discussion</li>
        </ul>
      </aside>
    </article>
  );
}

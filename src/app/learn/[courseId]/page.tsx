import Link from "next/link";
import { requireActor } from "@/lib/auth-server";
import { getPlayer } from "@/lib/services/learning";
import { badge, button, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Course" };

export default async function LearnPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const actor = await requireActor();

  let player;
  try {
    player = await getPlayer(actor, courseId);
  } catch {
    return (
      <div className={`${card} mx-auto max-w-lg space-y-3`}>
        <h1 className="text-2xl font-black">Not enrolled yet</h1>
        <p className={muted}>Enroll from the catalog to open this course.</p>
        <Link className={button} href="/">
          Browse courses
        </Link>
      </div>
    );
  }

  const next = player.sections.flatMap((s) => s.lessons).find((l) => l.id === player.nextLessonId);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <header className="space-y-2">
          <p className={badge}>Course</p>
          <h1 className="text-3xl font-black tracking-tight">{player.course.title}</h1>
          <p className={muted}>{player.course.summary}</p>
        </header>

        <section aria-labelledby="syllabus" className="space-y-4">
          <h2 id="syllabus" className="text-xl font-bold">
            Syllabus
          </h2>
          <ol className="space-y-3">
            {player.sections.map((section) => (
              <li key={section.id} className={card}>
                <h3 className="font-bold">{section.title}</h3>
                <ul className="mt-2 divide-y divide-line">
                  {section.lessons.map((lesson) => (
                    <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <span className="flex items-center gap-2">
                        <span aria-hidden>{lesson.completed ? "✓" : lesson.locked ? "🔒" : "○"}</span>
                        {lesson.locked ? (
                          <span className="text-muted">
                            {lesson.title} <span className="sr-only">(locked)</span>
                          </span>
                        ) : (
                          <Link className="font-medium hover:text-accent" href={`/learn/${courseId}/lessons/${lesson.id}`}>
                            {lesson.title}
                          </Link>
                        )}
                        {lesson.isPreview && <span className={badge}>preview</span>}
                      </span>
                      <span className={muted}>
                        {lesson.type} · {lesson.durationMin} min
                        {lesson.completed ? " · complete" : ""}
                        {!lesson.released ? " · dripped" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:h-fit">
        <div className={`${card} space-y-3`}>
          <p className="text-sm font-semibold text-muted">Your progress</p>
          <p className="text-3xl font-black">{player.percent}%</p>
          <div
            className="h-2 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-valuenow={player.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Course progress"
          >
            <div className="h-full rounded-full bg-accent" style={{ width: `${player.percent}%` }} />
          </div>
          {next ? (
            <Link className={`${button} w-full`} href={`/learn/${courseId}/lessons/${next.id}`}>
              {player.percent === 0 ? "Start" : "Continue"}: {next.title}
            </Link>
          ) : (
            <p className="text-sm font-semibold text-green-700">Course complete</p>
          )}
        </div>

        {player.certificate && (
          <div className={`${card} space-y-2`}>
            <p className="text-sm font-semibold text-muted">Certificate</p>
            <p className="font-bold">{player.certificate.revokedAt ? "Revoked" : "Issued"}</p>
            <Link className="text-sm font-semibold text-accent" href={`/verify/${player.certificate.code}`}>
              Open public verification →
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}

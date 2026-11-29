import Link from "next/link";
import { requireActor } from "@/lib/auth-server";
import { getTranscript } from "@/lib/services/assignments";
import { card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transcript" };

export default async function TranscriptPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const actor = await requireActor();

  let transcript;
  try {
    transcript = await getTranscript(actor, courseId);
  } catch (error) {
    return (
      <div className={`${card} mx-auto max-w-lg space-y-3`}>
        <h1 className="text-2xl font-black">Transcript unavailable</h1>
        <p className={muted}>{error instanceof Error ? error.message : "Enroll in the course first."}</p>
        <Link className="font-semibold text-accent" href="/dashboard">
          Back to my learning
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href={`/learn/${courseId}`}>
          ← {transcript.course.title}
        </Link>
        <h1 className="text-3xl font-black tracking-tight">Transcript</h1>
        <p className={muted}>
          {transcript.learner.name} · {transcript.course.title} · {transcript.progress}% of lessons complete
        </p>
      </header>

      <section aria-label="Final grade" className="grid gap-3 sm:grid-cols-3">
        <div className={`${card} p-4`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Weighted grade</p>
          <p className="mt-1 text-3xl font-black">
            {transcript.finalPercent === null ? "—" : `${transcript.finalPercent}%`}
          </p>
        </div>
        <div className={`${card} p-4`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Weights</p>
          <p className="mt-1 text-sm">
            Assignments {transcript.weights.assignments}% · Quizzes {transcript.weights.quizzes}%
          </p>
        </div>
        <div className={`${card} p-4`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Status</p>
          <p className="mt-1 text-sm font-bold capitalize">{transcript.status}</p>
        </div>
      </section>

      <section aria-labelledby="categories-heading" className="space-y-3">
        <h2 id="categories-heading" className="text-xl font-bold">
          Categories
        </h2>
        {transcript.categories.length === 0 ? (
          <p className={muted}>No graded work yet. Quiz results and graded assignments appear here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={`${card} w-full text-left text-sm`}>
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2">Category</th>
                  <th className="py-2">Weight</th>
                  <th className="py-2">Points</th>
                  <th className="py-2">Percent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {transcript.categories.map((category) => (
                  <tr key={category.name}>
                    <td className="py-2 capitalize">{category.name}</td>
                    <td className="py-2">{category.weight}%</td>
                    <td className="py-2">
                      {category.earned} / {category.max}
                    </td>
                    <td className="py-2">{category.max > 0 ? Math.round((category.earned / category.max) * 100) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="items-heading" className="space-y-3">
        <h2 id="items-heading" className="text-xl font-bold">
          Graded items
        </h2>
        {transcript.entries.length === 0 ? (
          <p className={muted}>Nothing graded yet.</p>
        ) : (
          <ul className="space-y-2">
            {transcript.entries.map((entry) => (
              <li key={entry.id} className={`${card} flex flex-wrap items-center justify-between gap-2 p-4 text-sm`}>
                <span>
                  <span className="font-semibold">{entry.label}</span>
                  <span className={`${muted} ml-2 capitalize`}>{entry.category}</span>
                </span>
                <span className="font-bold">
                  {entry.score}/{entry.maxScore}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

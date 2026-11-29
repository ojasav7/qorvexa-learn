import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { getAttemptResult } from "@/lib/services/assessments";
import { button, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quiz result" };

export default async function ResultPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string; attemptId: string }>;
}) {
  const { courseId, lessonId, attemptId } = await params;
  const actor = await requireActor();

  let result;
  try {
    result = await getAttemptResult(actor, attemptId);
  } catch {
    notFound();
  }
  if (!result) notFound();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <p className="text-sm text-muted">Attempt submitted {result.submittedAt.toLocaleString()}</p>
        <h1 className="text-3xl font-black tracking-tight">{result.passed ? "You passed" : "Not a pass yet"}</h1>
        <p className="text-5xl font-black">{result.score}%</p>
        {result.needsManual && (
          <p className={muted}>Some answers need a human to grade. Your final grade may change.</p>
        )}
      </header>

      <section aria-labelledby="review" className="space-y-3">
        <h2 id="review" className="text-xl font-bold">
          Review
        </h2>
        {result.corrections.map((correction) => (
          <article key={correction.id} className={card}>
            <p className="font-semibold">{correction.prompt}</p>
            <p className="mt-1 text-sm text-muted">
              {correction.earned} / {correction.max} points
            </p>
            <p className="mt-2 text-sm">
              Correct answer: <strong>{correction.correct.join(", ")}</strong>
            </p>
            {correction.explanation && <p className="mt-1 text-sm text-muted">{correction.explanation}</p>}
          </article>
        ))}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link className={button} href={`/learn/${courseId}`}>
          Back to the course
        </Link>
        <Link className={`${button} bg-white text-accent border border-line`} href={`/learn/${courseId}/quiz/${lessonId}`}>
          Try again
        </Link>
      </div>
    </div>
  );
}

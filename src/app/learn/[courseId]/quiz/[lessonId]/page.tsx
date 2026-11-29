import Link from "next/link";
import { requireActor } from "@/lib/auth-server";
import { getLearnerQuiz } from "@/lib/services/assessments";
import { startQuizAction } from "@/app/actions";
import { button, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quiz" };

export default async function QuizPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { courseId, lessonId } = await params;
  const { error } = await searchParams;
  const actor = await requireActor();

  let quiz;
  try {
    quiz = await getLearnerQuiz(actor, lessonId);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Quiz unavailable.";
    return (
      <div className={`${card} mx-auto max-w-lg space-y-3`}>
        <h1 className="text-2xl font-black">Quiz unavailable</h1>
        <p className={muted}>{message}</p>
        <Link className={button} href={`/learn/${courseId}`}>
          Back to the course
        </Link>
      </div>
    );
  }

  const attemptsLeft = Math.max(0, quiz.maxAttempts - quiz.attemptsUsed);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link className="text-sm text-muted hover:text-accent" href={`/learn/${courseId}`}>
        ← Back to course
      </Link>
      <header className="space-y-2">
        <h1 className="text-3xl font-black tracking-tight">Knowledge check</h1>
        <p className={muted}>
          {quiz.questions.length} questions · {quiz.timeLimitMin} minutes · pass at {quiz.passPercent}%
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className={`${card} space-y-4`}>
        <p className="text-sm">
          Attempts used: <strong>{quiz.attemptsUsed}</strong> of {quiz.maxAttempts}. The timer starts on the server
          when you press start and cannot be paused.
        </p>
        {attemptsLeft === 0 ? (
          <p className="font-semibold text-red-700">No attempts left. Ask your instructor for a reset.</p>
        ) : (
          <form action={startQuizAction}>
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="lessonId" value={lessonId} />
            <button className={button} type="submit">
              Start attempt
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

import Link from "next/link";
import { requireActor } from "@/lib/auth-server";
import { listReviewQueue } from "@/lib/services/review";
import { answerReviewAction } from "@/app/actions";
import { badge, button, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review" };

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; answered?: string }>;
}) {
  const actor = await requireActor();
  const flags = await searchParams;
  const due = await listReviewQueue(actor);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-2">
        <p className={badge}>Review</p>
        <h1 className="text-3xl font-black tracking-tight">Due today</h1>
        <p className={muted}>
          Questions you answered before, resurfaced by spaced repetition. A correct answer pushes the card further out;
          a wrong one brings it back sooner.
        </p>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {flags.answered && (
        <p
          role="status"
          className={
            flags.answered === "1"
              ? "rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
              : "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          }
        >
          {flags.answered === "1" ? "Correct — card rescheduled." : "Not quite — that card will come back sooner."}
        </p>
      )}

      {due.length === 0 ? (
        <div className={`${card} space-y-2`}>
          <p className="font-semibold">Nothing due right now.</p>
          <p className={muted}>
            Cards appear here after you answer quiz questions.{" "}
            <Link className="font-semibold text-accent" href="/dashboard">
              Back to my learning →
            </Link>
          </p>
        </div>
      ) : (
        <ol className="space-y-4">
          {due.map((item) => {
            const field = `answer:${item.questionId}`;
            return (
              <li key={item.questionId} className={`${card} space-y-3`}>
                <div className="space-y-1">
                  <p className="font-bold">{item.prompt}</p>
                  <p className={muted}>
                    {item.courseTitle} · {item.type} · seen {item.reps} time{item.reps === 1 ? "" : "s"}
                  </p>
                </div>
                <form action={answerReviewAction} className="space-y-3">
                  <input type="hidden" name="questionId" value={item.questionId} />
                  {item.type === "multi" ? (
                    <fieldset className="space-y-2">
                      <legend className={label}>Select every correct answer</legend>
                      {item.options.map((option) => (
                        <label key={option} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name={field} value={option} /> {option}
                        </label>
                      ))}
                    </fieldset>
                  ) : item.type === "single" || item.type === "truefalse" ? (
                    <fieldset className="space-y-2">
                      <legend className={label}>Choose one</legend>
                      {item.options.map((option) => (
                        <label key={option} className="flex items-center gap-2 text-sm">
                          <input type="radio" name={field} value={option} required /> {option}
                        </label>
                      ))}
                    </fieldset>
                  ) : (
                    <div className="space-y-1">
                      <label className={label} htmlFor={`answer-input-${item.questionId}`}>
                        Your answer
                      </label>
                      <input
                        className={input}
                        id={`answer-input-${item.questionId}`}
                        name={field}
                        type={item.type === "numeric" ? "number" : "text"}
                        step={item.type === "numeric" ? "any" : undefined}
                        required
                      />
                    </div>
                  )}
                  <button className={button} type="submit">
                    Check answer
                  </button>
                </form>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

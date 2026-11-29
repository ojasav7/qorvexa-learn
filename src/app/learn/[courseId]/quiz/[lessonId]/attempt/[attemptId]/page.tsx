import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { getAttemptForLearner } from "@/lib/services/assessments";
import { submitQuizAction } from "@/app/actions";
import { AttemptDraft } from "@/components/attempt-draft";
import { button, card, input, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Attempt" };

export default async function AttemptPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string; lessonId: string; attemptId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { courseId, lessonId, attemptId } = await params;
  const { error } = await searchParams;
  const actor = await requireActor();

  let attempt;
  try {
    attempt = await getAttemptForLearner(actor, attemptId);
  } catch {
    notFound();
  }
  if (attempt.submittedAt) redirect(`/learn/${courseId}/quiz/${lessonId}/result/${attemptId}`);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-black tracking-tight">Attempt in progress</h1>
        <p className={muted}>
          Deadline: {attempt.deadlineAt.toLocaleTimeString()} — submitted after that is rejected by the server.
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {attempt.expired && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The time limit has passed. Submitting will be rejected; contact your instructor.
        </p>
      )}

      <AttemptDraft formId="attempt-form" storageKey={`lms-attempt-${attemptId}`} />

      <form id="attempt-form" action={submitQuizAction} className="space-y-4">
        <input type="hidden" name="courseId" value={courseId} />
        <input type="hidden" name="lessonId" value={lessonId} />
        <input type="hidden" name="attemptId" value={attemptId} />
        <input type="hidden" name="blurCount" value="0" />

        {attempt.questions.map((question, index) => (
          <fieldset key={question.id} className={`${card} space-y-3`}>
            <legend className="px-1 font-semibold">
              {index + 1}. {question.prompt}{" "}
              <span className="text-xs font-normal text-muted">({question.points} pt)</span>
            </legend>

            {(question.type === "single" || question.type === "truefalse") &&
              (question.type === "truefalse" ? ["true", "false"] : question.options).map((option) => (
                <label key={option} className="flex items-center gap-2 text-sm">
                  <input type="radio" name={`answer:${question.id}`} value={option} required />
                  {option}
                </label>
              ))}

            {question.type === "multi" &&
              question.options.map((option) => (
                <label key={option} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name={`answer:${question.id}`} value={option} />
                  {option}
                </label>
              ))}

            {question.type === "numeric" && (
              <input
                className={input}
                type="number"
                step="any"
                name={`answer:${question.id}`}
                aria-label="Numeric answer"
                required
              />
            )}

            {(question.type === "short" || question.type === "essay" || question.type === "file") && (
              <textarea
                className={input}
                name={`answer:${question.id}`}
                rows={question.type === "essay" ? 6 : 2}
                aria-label={question.type === "file" ? "File URL" : "Your answer"}
                required={question.type !== "file"}
              />
            )}

            {question.type === "match" && (
              <input className={input} name={`answer:${question.id}`} aria-label="Ordered answer, comma separated" placeholder="a, b, c" />
            )}
          </fieldset>
        ))}

        <button className={button} type="submit">
          Submit attempt
        </button>
      </form>
    </div>
  );
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { getQuizEditor } from "@/lib/services/assessments";
import { addQuestionAction, deleteQuestionAction, saveQuizAction } from "@/app/actions";
import { badge, button, buttonQuiet, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quiz builder" };

const TYPES = ["single", "multi", "truefalse", "short", "numeric", "essay", "file", "match"] as const;

export default async function QuizBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; lessonId: string }>;
  searchParams: Promise<{ error?: string; saved?: string; added?: string; deleted?: string }>;
}) {
  const { id, lessonId } = await params;
  const flags = await searchParams;
  const actor = await requireActor();
  if (!can(actor.role, "course:update")) redirect("/dashboard");

  let editor;
  try {
    editor = await getQuizEditor(actor, lessonId);
  } catch {
    notFound();
  }
  if (editor.courseId !== id) notFound();

  const quiz = editor.quiz;
  const locked = editor.attemptCount > 0;
  const totalPoints = editor.questions.reduce((sum, question) => sum + question.points, 0);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href={`/admin/courses/${id}`}>
          ← {editor.courseTitle}
        </Link>
        <p className={badge}>Quiz</p>
        <h1 className="text-3xl font-black tracking-tight">{editor.lessonTitle}</h1>
        <p className={muted}>
          {editor.questions.length} questions · {totalPoints} points total
          {locked ? ` · ${editor.attemptCount} attempts already recorded, questions locked` : ""}
        </p>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {(flags.saved || flags.added || flags.deleted) && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {flags.saved ? "Quiz settings saved. " : ""}
          {flags.added ? "Question added. " : ""}
          {flags.deleted ? "Question deleted. " : ""}
        </p>
      )}

      <section aria-labelledby="settings-heading" className={`${card} space-y-3`}>
        <h2 id="settings-heading" className="text-xl font-bold">
          {quiz ? "Quiz settings" : "Create the quiz"}
        </h2>
        <form action={saveQuizAction} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="courseId" value={id} />
          <input type="hidden" name="lessonId" value={lessonId} />
          <div className="space-y-1">
            <label className={label} htmlFor="passPercent">
              Pass mark (%)
            </label>
            <input
              className={input}
              id="passPercent"
              name="passPercent"
              type="number"
              min={1}
              max={100}
              defaultValue={quiz?.passPercent ?? 70}
            />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="timeLimitMin">
              Time limit (minutes)
            </label>
            <input
              className={input}
              id="timeLimitMin"
              name="timeLimitMin"
              type="number"
              min={1}
              max={600}
              defaultValue={quiz?.timeLimitMin ?? 15}
            />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="maxAttempts">
              Attempts allowed
            </label>
            <input
              className={input}
              id="maxAttempts"
              name="maxAttempts"
              type="number"
              min={1}
              max={20}
              defaultValue={quiz?.maxAttempts ?? 3}
            />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="shuffle" defaultChecked={quiz?.shuffle ?? true} /> Shuffle question order per
            attempt
          </label>
          <div className="sm:col-span-3">
            <button className={quiz ? buttonQuiet : button} type="submit">
              {quiz ? "Save settings" : "Create quiz"}
            </button>
          </div>
        </form>
        <p className="text-xs text-muted">
          The deadline is enforced on the server with a 30-second grace period; the timer cannot be paused.
        </p>
      </section>

      {quiz && (
        <>
          <section aria-labelledby="questions-heading" className="space-y-3">
            <h2 id="questions-heading" className="text-xl font-bold">
              Questions
            </h2>
            {editor.questions.length === 0 ? (
              <p className={muted}>No questions yet. Add the first one below.</p>
            ) : (
              <ol className="space-y-3">
                {editor.questions.map((question, index) => (
                  <li key={question.id} className={`${card} space-y-3`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="font-bold">
                          {index + 1}. {question.prompt}
                        </p>
                        <p className={muted}>
                          {question.type} · {question.points} {question.points === 1 ? "point" : "points"}
                          {question.type === "numeric" && question.tolerance !== null
                            ? ` · tolerance ±${question.tolerance}`
                            : ""}
                        </p>
                      </div>
                      <form action={deleteQuestionAction}>
                        <input type="hidden" name="courseId" value={id} />
                        <input type="hidden" name="lessonId" value={lessonId} />
                        <input type="hidden" name="questionId" value={question.id} />
                        <button className="text-xs font-semibold text-red-700 disabled:opacity-40" type="submit" disabled={locked}>
                          Delete
                        </button>
                      </form>
                    </div>
                    {question.options.length > 0 && (
                      <ul className="space-y-1 text-sm">
                        {question.options.map((option) => (
                          <li key={option} className="flex items-center gap-2">
                            <span className="text-muted">{question.correct.includes(option) ? "✓" : "·"}</span>
                            <span className={question.correct.includes(option) ? "font-semibold" : ""}>{option}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {question.type === "essay" || question.type === "file" ? (
                      <p className={muted}>Graded manually from the submissions list.</p>
                    ) : question.options.length === 0 ? (
                      <p className="text-sm">
                        Answer key: <span className="font-semibold">{question.correct.join(", ")}</span>
                      </p>
                    ) : null}
                    {question.explanation && <p className="text-sm text-muted">Why: {question.explanation}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-labelledby="add-question-heading" className={`${card} space-y-3`}>
            <h2 id="add-question-heading" className="text-xl font-bold">
              Add a question
            </h2>
            {locked ? (
              <p className={muted}>
                This quiz already has attempts, so its questions are locked to keep past results reproducible.
              </p>
            ) : (
              <form action={addQuestionAction} className="space-y-3">
                <input type="hidden" name="courseId" value={id} />
                <input type="hidden" name="lessonId" value={lessonId} />
                <input type="hidden" name="quizId" value={quiz.id} />
                <div className="space-y-1">
                  <label className={label} htmlFor="prompt">
                    Prompt
                  </label>
                  <textarea className={input} id="prompt" name="prompt" rows={2} required />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className={label} htmlFor="type">
                      Type
                    </label>
                    <select className={input} id="type" name="type" defaultValue="single">
                      {TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className={label} htmlFor="points">
                      Points
                    </label>
                    <input className={input} id="points" name="points" type="number" min={1} max={100} defaultValue={1} />
                  </div>
                  <div className="space-y-1">
                    <label className={label} htmlFor="tolerance">
                      Numeric tolerance
                    </label>
                    <input className={input} id="tolerance" name="tolerance" type="number" min={0} step="0.01" />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className={label} htmlFor="options">
                      Options — one per line
                    </label>
                    <textarea className={input} id="options" name="options" rows={4} placeholder={"Cross-docking\nCycle counting\nBatch picking"} />
                    <p className="text-xs text-muted">Needed for single, multi, truefalse and match questions.</p>
                  </div>
                  <div className="space-y-1">
                    <label className={label} htmlFor="correct">
                      Correct answer(s) — one per line
                    </label>
                    <textarea className={input} id="correct" name="correct" rows={4} placeholder="Cross-docking" />
                    <p className="text-xs text-muted">
                      Must match an option exactly for choice questions. Short answers are matched ignoring case and
                      spacing. Leave blank for essay/file.
                    </p>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className={label} htmlFor="explanation">
                    Explanation shown after submitting (optional)
                  </label>
                  <input className={input} id="explanation" name="explanation" />
                </div>
                <button className={button} type="submit">
                  Add question
                </button>
              </form>
            )}
          </section>

          <p className="text-sm text-muted">
            Question and setting changes apply immediately. Publish the course to record a new immutable version
            snapshot.
          </p>
        </>
      )}
    </div>
  );
}

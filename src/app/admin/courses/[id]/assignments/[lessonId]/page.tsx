import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { getAssignmentEditor } from "@/lib/services/assignments";
import { gradeSubmissionAction, saveAssignmentAction } from "@/app/actions";
import { badge, button, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Grade assignments" };

export default async function AssignmentEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; lessonId: string }>;
  searchParams: Promise<{ error?: string; saved?: string; graded?: string }>;
}) {
  const { id, lessonId } = await params;
  const flags = await searchParams;
  const actor = await requireActor();
  if (!can(actor.role, "grade:write")) redirect("/dashboard");

  let editor;
  try {
    editor = await getAssignmentEditor(actor, lessonId);
  } catch {
    notFound();
  }
  if (editor.courseId !== id) notFound();

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href={`/admin/courses/${id}`}>
          ← {editor.courseTitle}
        </Link>
        <p className={badge}>Assignment</p>
        <h1 className="text-3xl font-black tracking-tight">{editor.lessonTitle}</h1>
        <p className={muted}>Submissions are graded individually; late work is penalised from the due date.</p>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {(flags.saved || flags.graded) && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {flags.saved ? "Assignment saved. " : ""}
          {flags.graded ? "Grade recorded and the lesson marked complete." : ""}
        </p>
      )}

      <section aria-labelledby="details-heading" className={`${card} space-y-3`}>
        <h2 id="details-heading" className="text-xl font-bold">
          Assignment details
        </h2>
        <form action={saveAssignmentAction} className="space-y-3">
          <input type="hidden" name="courseId" value={id} />
          <input type="hidden" name="lessonId" value={lessonId} />
          <div className="space-y-1">
            <label className={label} htmlFor="title">
              Title
            </label>
            <input className={input} id="title" name="title" required defaultValue={editor.assignment?.title ?? editor.lessonTitle} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="instructions">
              Instructions
            </label>
            <textarea className={input} id="instructions" name="instructions" rows={5} defaultValue={editor.assignment?.instructions ?? ""} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="dueAt">
              Due date
            </label>
            <input
              className={input}
              id="dueAt"
              name="dueAt"
              type="datetime-local"
              defaultValue={editor.assignment?.dueAt ? editor.assignment.dueAt.toISOString().slice(0, 16) : ""}
            />
          </div>
          <button className={button} type="submit">
            Save assignment
          </button>
        </form>
      </section>

      <section aria-labelledby="submissions-heading" className="space-y-4">
        <h2 id="submissions-heading" className="text-xl font-bold">
          Submissions ({editor.submissions.length})
        </h2>
        {editor.submissions.length === 0 ? (
          <p className={muted}>No submissions yet.</p>
        ) : (
          <ul className="space-y-4">
            {editor.submissions.map((submission) => {
              const late = Boolean(editor.assignment?.dueAt && submission.submittedAt > editor.assignment.dueAt);
              return (
                <li key={submission.id} className={`${card} space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{submission.user.name}</p>
                      <p className={muted}>{submission.user.email}</p>
                    </div>
                    <div className="text-right text-sm">
                      <p className={muted}>Submitted {submission.submittedAt.toLocaleString()}</p>
                      {late && <p className="font-semibold text-amber-700">Late — penalty applies</p>}
                      {submission.gradedAt && <p className="font-semibold text-green-700">Graded {submission.grade}/100</p>}
                    </div>
                  </div>
                  <div className="whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{submission.content || "—"}</div>
                  {submission.fileUrl && (
                    <a className="text-sm font-semibold text-accent" href={submission.fileUrl} target="_blank" rel="noreferrer noopener">
                      Open submitted file →
                    </a>
                  )}
                  <form action={gradeSubmissionAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="courseId" value={id} />
                    <input type="hidden" name="lessonId" value={lessonId} />
                    <input type="hidden" name="submissionId" value={submission.id} />
                    <div className="space-y-1">
                      <label className={label} htmlFor={`score-${submission.id}`}>
                        Score / 100
                      </label>
                      <input
                        className={`${input} w-24`}
                        id={`score-${submission.id}`}
                        name="score"
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        defaultValue={submission.grade ?? ""}
                        required
                      />
                    </div>
                    <div className="min-w-56 flex-1 space-y-1">
                      <label className={label} htmlFor={`feedback-${submission.id}`}>
                        Feedback
                      </label>
                      <input
                        className={input}
                        id={`feedback-${submission.id}`}
                        name="feedback"
                        defaultValue={submission.feedback ?? ""}
                        placeholder="What was strong, what to fix"
                      />
                    </div>
                    <button className={button} type="submit">
                      {submission.gradedAt ? "Regrade" : "Save grade"}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { getPlayer, getLessonNotes } from "@/lib/services/learning";
import { listDiscussion } from "@/lib/services/admin";
import { getAssignmentForLearner } from "@/lib/services/assignments";
import { bookmarkAction, completeLessonAction, discussionAction, saveNoteAction, submitAssignmentAction } from "@/app/actions";
import { TutorBox } from "@/components/tutor-box";
import { badge, button, buttonQuiet, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lesson" };

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
  searchParams: Promise<{ error?: string; done?: string; note?: string; submitted?: string }>;
}) {
  const { courseId, lessonId } = await params;
  const { error, done, note: noteSaved, submitted } = await searchParams;
  const actor = await requireActor();

  let player;
  try {
    player = await getPlayer(actor, courseId);
  } catch {
    notFound();
  }
  const lessons = player.sections.flatMap((section) => section.lessons);
  const lesson = lessons.find((l) => l.id === lessonId);
  if (!lesson) notFound();

  const [note, discussion, assignment] = await Promise.all([
    getLessonNotes(actor, lessonId),
    listDiscussion(lessonId),
    lesson.type === "assignment" ? getAssignmentForLearner(actor, lessonId).catch(() => null) : Promise.resolve(null),
  ]);
  const index = lessons.findIndex((l) => l.id === lessonId);
  const previous = index > 0 ? lessons[index - 1] : null;
  const next = index >= 0 && index < lessons.length - 1 ? lessons[index + 1] : null;

  return (
    <div className="space-y-8">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link className="hover:text-accent" href={`/learn/${courseId}`}>
          {player.course.title}
        </Link>{" "}
        / <span>{lesson.title}</span>
      </nav>

      <header className="space-y-2">
        <p className={badge}>{lesson.type}</p>
        <h1 className="text-3xl font-black tracking-tight">{lesson.title}</h1>
        <p className={muted}>
          {lesson.durationMin} minutes {lesson.completed ? "· completed" : ""}
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Lesson marked complete.
        </p>
      )}

      {lesson.locked ? (
        <div className={card}>
          <p className="font-semibold">This lesson is locked.</p>
          <p className={muted}>It unlocks when the course releases it, or after you enroll.</p>
        </div>
      ) : (
        <article className={`${card} space-y-4`}>
          {lesson.type === "video" && lesson.videoUrl && (
            <video className="aspect-video w-full rounded-xl bg-black" controls preload="metadata" src={lesson.videoUrl}>
              {lesson.captionsUrl && <track kind="captions" src={lesson.captionsUrl} srcLang="en" label="English" default />}
              Your browser cannot play this video.
            </video>
          )}
          {lesson.type === "audio" && lesson.videoUrl && (
            <audio className="w-full" controls preload="metadata" src={lesson.videoUrl}>
              Your browser cannot play this audio.
            </audio>
          )}
          {lesson.type === "embed" && lesson.embedUrl && (
            <iframe
              className="aspect-video w-full rounded-xl border border-line"
              src={lesson.embedUrl}
              title={lesson.title}
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allow="fullscreen; picture-in-picture"
            />
          )}
          {lesson.type === "pdf" && lesson.videoUrl && (
            <a className={buttonQuiet} href={lesson.videoUrl} target="_blank" rel="noreferrer noopener">
              Open the PDF in a new tab
            </a>
          )}
          {lesson.content && <div className="whitespace-pre-wrap text-lg leading-relaxed">{lesson.content}</div>}

          {lesson.type === "quiz" && (
            <Link className={button} href={`/learn/${courseId}/quiz/${lessonId}`}>
              {lesson.completed ? "Review quiz" : "Take the quiz"}
            </Link>
          )}
          {lesson.type === "assignment" && (
            <section aria-labelledby="assignment-heading" className="space-y-3 rounded-xl border border-line p-4">
              <h2 id="assignment-heading" className="text-lg font-bold">
                {assignment?.title ?? "Assignment"}
              </h2>
              {submitted && (
                <p role="status" className="text-sm font-semibold text-green-700">
                  Submission saved.
                </p>
              )}
              {!assignment ? (
                <p className={muted}>Your instructor has not published this assignment yet.</p>
              ) : (
                <>
                  {assignment.instructions && <p className="whitespace-pre-wrap text-sm">{assignment.instructions}</p>}
                  <p className={muted}>
                    {assignment.dueAt ? `Due ${assignment.dueAt.toLocaleString()} — late work loses 10% per day, capped at 50%.` : "No due date."}
                  </p>
                  {assignment.submission?.gradedAt ? (
                    <div className="rounded-xl bg-paper p-3 text-sm">
                      <p className="font-bold">
                        Graded: {assignment.submission.grade}/100
                      </p>
                      {assignment.submission.feedback && <p className="mt-1">{assignment.submission.feedback}</p>}
                      <p className={`${muted} mt-1`}>Submitted {assignment.submission.submittedAt.toLocaleString()}</p>
                    </div>
                  ) : (
                    <form action={submitAssignmentAction} className="space-y-2">
                      <input type="hidden" name="courseId" value={courseId} />
                      <input type="hidden" name="lessonId" value={lessonId} />
                      <label className={label} htmlFor="assignment-body">
                        Your answer
                      </label>
                      <textarea
                        className={input}
                        id="assignment-body"
                        name="content"
                        rows={6}
                        defaultValue={assignment.submission?.content ?? ""}
                        placeholder="Write your submission…"
                      />
                      <label className={label} htmlFor="assignment-file">
                        File link (optional, https)
                      </label>
                      <input
                        className={input}
                        id="assignment-file"
                        name="fileUrl"
                        type="url"
                        defaultValue={assignment.submission?.fileUrl ?? ""}
                        placeholder="https://…"
                      />
                      <button className={button} type="submit">
                        {assignment.submission ? "Replace submission" : "Submit assignment"}
                      </button>
                      <p className="text-xs text-muted">Grading unlocks after you submit; graded work cannot be replaced.</p>
                    </form>
                  )}
                </>
              )}
            </section>
          )}

          {!lesson.completed && lesson.type !== "quiz" && (
            <form action={completeLessonAction}>
              <input type="hidden" name="courseId" value={courseId} />
              <input type="hidden" name="lessonId" value={lessonId} />
              <input type="hidden" name="watchedPercent" value="100" />
              <button className={button} type="submit">
                Mark lesson complete
              </button>
            </form>
          )}
          {lesson.completed && <p className="text-sm font-semibold text-green-700">✓ Completed</p>}

          <form action={bookmarkAction}>
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="lessonId" value={lessonId} />
            <button className="text-sm font-semibold text-accent" type="submit">
              Toggle bookmark
            </button>
          </form>
        </article>
      )}

      <section aria-labelledby="notes-heading" className={`${card} space-y-3`}>
        <h2 id="notes-heading" className="text-lg font-bold">
          Your notes
        </h2>
        {noteSaved && <p className="text-sm text-green-700">Note saved.</p>}
        <form action={saveNoteAction} className="space-y-2">
          <input type="hidden" name="courseId" value={courseId} />
          <input type="hidden" name="lessonId" value={lessonId} />
          <label className={label} htmlFor="note">
            Private to you
          </label>
          <textarea className={input} id="note" name="body" rows={4} defaultValue={note?.body ?? ""} required />
          <button className={buttonQuiet} type="submit">
            Save note
          </button>
        </form>
      </section>

      <TutorBox courseId={courseId} />

      <section id="discussion" aria-labelledby="discussion-heading" className={`${card} space-y-3`}>
        <h2 id="discussion-heading" className="text-lg font-bold">
          Discussion
        </h2>
        {discussion.length === 0 ? (
          <p className={muted}>No questions yet. Ask the first one.</p>
        ) : (
          <ul className="space-y-3">
            {discussion.map((post) => (
              <li key={post.id} className="rounded-xl bg-paper p-3">
                <p className="text-sm font-semibold">{post.author}</p>
                <p className="text-sm">{post.body}</p>
                <p className="mt-1 text-xs text-muted">{new Date(post.createdAt).toLocaleString()}</p>
              </li>
            ))}
          </ul>
        )}
        <form action={discussionAction} className="space-y-2">
          <input type="hidden" name="courseId" value={courseId} />
          <input type="hidden" name="lessonId" value={lessonId} />
          <label className="sr-only" htmlFor="post">
            Your question
          </label>
          <textarea className={input} id="post" name="body" rows={3} placeholder="Ask a question…" required />
          <button className={buttonQuiet} type="submit">
            Post
          </button>
        </form>
      </section>

      <nav aria-label="Lesson navigation" className="flex justify-between gap-3">
        {previous && !previous.locked ? (
          <Link className={buttonQuiet} href={`/learn/${courseId}/lessons/${previous.id}`}>
            ← {previous.title}
          </Link>
        ) : (
          <span />
        )}
        {next && !next.locked && (
          <Link className={buttonQuiet} href={`/learn/${courseId}/lessons/${next.id}`}>
            {next.title} →
          </Link>
        )}
      </nav>
    </div>
  );
}

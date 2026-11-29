import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { getEditorCourse } from "@/lib/services/courses";
import { courseStats, listAnnouncements, listCourseEnrollments } from "@/lib/services/admin";
import { parseWeights } from "@/lib/services/assignments";
import { formatMinor } from "@/lib/domain/money";
import {
  addLessonAction,
  addSectionAction,
  announceAction,
  importLearnersAction,
  publishCourseAction,
  updateCourseAction,
} from "@/app/actions";
import { badge, button, buttonQuiet, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Course editor" };

export default async function CourseEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; published?: string; imported?: string; skipped?: string; announced?: string }>;
}) {
  const { id } = await params;
  const flags = await searchParams;
  const actor = await requireActor();
  if (!can(actor.role, "course:update")) redirect("/dashboard");

  let course;
  try {
    course = await getEditorCourse(actor, id);
  } catch {
    notFound();
  }
  const [stats, enrollments, announcements] = await Promise.all([
    courseStats(actor, id).catch(() => null),
    listCourseEnrollments(actor, id).catch(() => []),
    listAnnouncements(id),
  ]);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Link className="text-sm text-muted hover:text-accent" href="/admin">
            ← All courses
          </Link>
          <h1 className="text-3xl font-black tracking-tight">{course.title}</h1>
          <p className={muted}>
            <span className={badge}>{course.status}</span> · version {course.version} · {formatMinor(course.priceCents, course.currency)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={buttonQuiet} href={`/admin/courses/${course.id}/certificates`}>
            Certificates
          </Link>
          <Link className={buttonQuiet} href={`/admin/courses/${course.id}/cohorts`}>
            Cohorts
          </Link>
          <a className={buttonQuiet} href={`/api/reports/${course.id}/csv`}>
            Export learners CSV
          </a>
          <form action={publishCourseAction}>
            <input type="hidden" name="courseId" value={course.id} />
            <button className={button} type="submit">
              {course.status === "published" ? "Publish new version" : "Publish"}
            </button>
          </form>
        </div>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {(flags.saved || flags.published || flags.announced || flags.imported) && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {flags.saved ? "Course settings saved. " : ""}
          {flags.published ? "Course published. " : ""}
          {flags.announced ? "Announcement queued. " : ""}
          {flags.imported ? `${flags.imported} learners imported, ${flags.skipped ?? 0} skipped. ` : ""}
        </p>
      )}

      {stats && (
        <section aria-label="Course statistics" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Enrollments", stats.enrollments],
            ["Completed", stats.completed],
            ["Completion", `${stats.completionRate}%`],
            ["Avg progress", `${stats.averageProgress}%`],
            ["Certificates", stats.certificates],
            ["Revenue", formatMinor(stats.revenueCents)],
          ].map(([labelText, value]) => (
            <div key={String(labelText)} className={`${card} p-4`}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{labelText}</p>
              <p className="mt-1 text-2xl font-black">{value}</p>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="curriculum-heading" className="space-y-4">
        <h2 id="curriculum-heading" className="text-xl font-bold">
          Curriculum
        </h2>
        {course.curriculum.length === 0 && <p className={muted}>No sections yet. Add the first one below.</p>}
        <ol className="space-y-3">
          {course.curriculum.map((section) => (
            <li key={section.id} className={card}>
              <h3 className="font-bold">{section.title}</h3>
              <ul className="mt-2 divide-y divide-line">
                {section.lessons.map((lesson) => (
                  <li key={lesson.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      {lesson.title}
                      {lesson.isPreview ? " · preview" : ""}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={muted}>
                        {lesson.type} · {lesson.durationMin} min
                      </span>
                      {lesson.type === "assignment" && (
                        <Link className="text-xs font-semibold text-accent" href={`/admin/courses/${course.id}/assignments/${lesson.id}`}>
                          Grade submissions →
                        </Link>
                      )}
                      {lesson.type === "quiz" && (
                        <Link className="text-xs font-semibold text-accent" href={`/admin/courses/${course.id}/quiz/${lesson.id}`}>
                          {lesson.quiz ? "Edit quiz" : "Build quiz"} →
                        </Link>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Add a lesson to “{section.title}”</summary>
                <form action={addLessonAction} className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input type="hidden" name="courseId" value={course.id} />
                  <input type="hidden" name="sectionId" value={section.id} />
                  <input className={input} name="title" placeholder="Lesson title" required />
                  <select className={input} name="type" defaultValue="text" aria-label="Lesson type">
                    {["text", "video", "audio", "pdf", "embed", "quiz", "assignment", "live"].map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                  <input className={input} name="durationMin" type="number" min={1} defaultValue={5} aria-label="Duration in minutes" />
                  <input className={input} name="videoUrl" placeholder="Media URL (video/audio/pdf)" />
                  <input className={input} name="captionsUrl" placeholder="Captions URL (VTT)" />
                  <input className={input} name="embedUrl" placeholder="Embed URL (https only)" />
                  <input className={input} name="releaseAfterDays" type="number" min={0} placeholder="Drip after N days" />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="isPreview" /> Free preview
                  </label>
                  <textarea className={`${input} sm:col-span-2`} name="content" rows={4} placeholder="Lesson text (shown to learners)" />
                  <button className={button} type="submit">
                    Add lesson
                  </button>
                </form>
              </details>
            </li>
          ))}
        </ol>

        <form action={addSectionAction} className={`${card} flex flex-wrap items-end gap-3`}>
          <input type="hidden" name="courseId" value={course.id} />
          <div className="flex-1 space-y-1">
            <label className={label} htmlFor="section-title">
              New section
            </label>
            <input className={input} id="section-title" name="title" placeholder="Week one" required />
          </div>
          <button className={buttonQuiet} type="submit">
            Add section
          </button>
        </form>
      </section>

      <section aria-labelledby="students-heading" className={`${card} space-y-3`}>
        <h2 id="students-heading" className="text-xl font-bold">
          Learners
        </h2>
        {enrollments.length === 0 ? (
          <p className={muted}>No enrollments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2">Learner</th>
                  <th className="py-2">Status</th>
                  <th className="py-2">Progress</th>
                  <th className="py-2">Enrolled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {enrollments.map((enrollment) => (
                  <tr key={enrollment.id}>
                    <td className="py-2">
                      <span className="font-medium">{enrollment.user.name}</span>
                      <span className={`${muted} block text-xs`}>{enrollment.user.email}</span>
                    </td>
                    <td className="py-2">{enrollment.status}</td>
                    <td className="py-2">{enrollment.courseProgress?.percent ?? 0}%</td>
                    <td className="py-2">{enrollment.createdAt.toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-accent">Import learners from CSV</summary>
          <form action={importLearnersAction} className="mt-3 space-y-2">
            <input type="hidden" name="courseId" value={course.id} />
            <label className={label} htmlFor="csv">
              CSV with email,name,role
            </label>
            <textarea className={input} id="csv" name="csv" rows={4} placeholder={"email,name,role\nada@example.com,Ada,learner"} required />
            <button className={buttonQuiet} type="submit">
              Import and enroll
            </button>
            <p className="text-xs text-muted">
              Temporary passwords are returned by the admin import API only, never written to logs or the page.
            </p>
          </form>
        </details>
      </section>

      <section aria-labelledby="announce-heading" className={`${card} space-y-3`}>
        <h2 id="announce-heading" className="text-xl font-bold">
          Announcements
        </h2>
        {announcements.length > 0 && (
          <ul className="space-y-2 text-sm">
            {announcements.map((announcement) => (
              <li key={announcement.id} className="rounded-xl bg-paper p-3">
                <p className="font-semibold">{announcement.title}</p>
                <p>{announcement.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form action={announceAction} className="space-y-2">
          <input type="hidden" name="courseId" value={course.id} />
          <input className={input} name="title" placeholder="Title" required />
          <textarea className={input} name="body" rows={3} placeholder="Message to every active learner" required />
          <button className={buttonQuiet} type="submit">
            Queue announcement
          </button>
        </form>
      </section>

      <section aria-labelledby="settings-heading" className={`${card} space-y-3`}>
        <h2 id="settings-heading" className="text-xl font-bold">
          Settings
        </h2>
        <form action={updateCourseAction} className="space-y-3">
          <input type="hidden" name="courseId" value={course.id} />
          <div className="space-y-1">
            <label className={label} htmlFor="title">
              Title
            </label>
            <input className={input} id="title" name="title" defaultValue={course.title} required />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="summary">
              Summary
            </label>
            <input className={input} id="summary" name="summary" defaultValue={course.summary} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="description">
              Description
            </label>
            <textarea className={input} id="description" name="description" rows={4} defaultValue={course.description} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={label} htmlFor="price">
                Price
              </label>
              <input className={input} id="price" name="price" type="number" min={0} step="0.01" defaultValue={course.priceCents / 100} />
            </div>
            <div className="space-y-1">
              <label className={label} htmlFor="validityMonths">
                Certificate validity (months)
              </label>
              <input
                className={input}
                id="validityMonths"
                name="validityMonths"
                type="number"
                min={1}
                defaultValue={course.certificateValidityMonths ?? ""}
              />
            </div>
            <div className="space-y-1">
              <label className={label} htmlFor="assignmentWeight">
                Assignments weight (%)
              </label>
              <input
                className={input}
                id="assignmentWeight"
                name="assignmentWeight"
                type="number"
                min={0}
                max={100}
                defaultValue={parseWeights(course.gradeWeights).assignments}
              />
            </div>
            <div className="space-y-1">
              <label className={label} htmlFor="quizWeight">
                Quizzes weight (%)
              </label>
              <input
                className={input}
                id="quizWeight"
                name="quizWeight"
                type="number"
                min={0}
                max={100}
                defaultValue={parseWeights(course.gradeWeights).quizzes}
              />
            </div>
          </div>
          <p className="text-xs text-muted">Assignment and quiz weights must add up to 100.</p>
          <button className={buttonQuiet} type="submit">
            Save settings
          </button>
        </form>
      </section>
    </div>
  );
}

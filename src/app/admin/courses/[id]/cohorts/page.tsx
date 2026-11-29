import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { listCohorts } from "@/lib/services/admin";
import { getEditorCourse } from "@/lib/services/courses";
import { addCohortMemberAction, createCohortAction } from "@/app/actions";
import { badge, button, buttonQuiet, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cohorts" };

export default async function CohortsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; created?: string; added?: string }>;
}) {
  const { id } = await params;
  const flags = await searchParams;
  const actor = await requireActor();
  if (!can(actor.role, "enrollment:manage")) redirect("/dashboard");

  let course;
  try {
    course = await getEditorCourse(actor, id);
  } catch {
    notFound();
  }
  const cohorts = await listCohorts(actor, id);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href={`/admin/courses/${id}`}>
          ← {course.title}
        </Link>
        <p className={badge}>Cohorts</p>
        <h1 className="text-3xl font-black tracking-tight">Grouped delivery</h1>
        <p className={muted}>
          Adding a learner to a cohort enrolls them in this course immediately. Seats of 0 mean unlimited.
        </p>
      </header>

      {flags.error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {flags.error}
        </p>
      )}
      {(flags.created || flags.added) && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {flags.created ? "Cohort created. " : ""}
          {flags.added ? "Learner added and enrolled. " : ""}
        </p>
      )}

      <section aria-labelledby="new-cohort-heading" className={`${card} space-y-3`}>
        <h2 id="new-cohort-heading" className="text-xl font-bold">
          New cohort
        </h2>
        <form action={createCohortAction} className="grid gap-3 sm:grid-cols-4">
          <input type="hidden" name="courseId" value={id} />
          <div className="space-y-1 sm:col-span-2">
            <label className={label} htmlFor="name">
              Name
            </label>
            <input className={input} id="name" name="name" placeholder="Autumn intake" required />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="seats">
              Seats
            </label>
            <input className={input} id="seats" name="seats" type="number" min={0} defaultValue={0} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="startsAt">
              Starts
            </label>
            <input className={input} id="startsAt" name="startsAt" type="date" />
          </div>
          <div className="sm:col-span-4">
            <button className={button} type="submit">
              Create cohort
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="cohorts-heading" className="space-y-3">
        <h2 id="cohorts-heading" className="text-xl font-bold">
          Cohorts ({cohorts.length})
        </h2>
        {cohorts.length === 0 ? (
          <p className={muted}>No cohorts yet.</p>
        ) : (
          <ul className="space-y-3">
            {cohorts.map((cohort) => {
              const full = cohort.seats > 0 && cohort._count.members >= cohort.seats;
              return (
                <li key={cohort.id} className={`${card} space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{cohort.name}</p>
                      <p className={muted}>
                        {cohort._count.members} member{cohort._count.members === 1 ? "" : "s"} ·{" "}
                        {cohort.seats > 0 ? `${cohort.seats} seats` : "unlimited seats"}
                        {cohort.startsAt ? ` · starts ${cohort.startsAt.toLocaleDateString()}` : ""}
                      </p>
                    </div>
                    {full && <span className={badge}>full</span>}
                  </div>
                  {cohort.members.length > 0 && (
                    <ul className="divide-y divide-line text-sm">
                      {cohort.members.map((member) => (
                        <li key={member.id} className="flex items-center justify-between gap-3 py-1.5">
                          <span className="font-medium">{member.user.name}</span>
                          <span className={muted}>{member.user.email}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form action={addCohortMemberAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="courseId" value={id} />
                    <input type="hidden" name="cohortId" value={cohort.id} />
                    <div className="min-w-56 flex-1 space-y-1">
                      <label className={label} htmlFor={`email-${cohort.id}`}>
                        Add a learner by email
                      </label>
                      <input
                        className={input}
                        id={`email-${cohort.id}`}
                        name="email"
                        type="email"
                        placeholder="learner@example.com"
                        required
                      />
                    </div>
                    <button className={buttonQuiet} type="submit" disabled={full}>
                      Add to cohort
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

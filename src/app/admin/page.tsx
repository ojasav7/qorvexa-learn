import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { listEditableCourses } from "@/lib/services/courses";
import { badge, button, buttonQuiet, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teach" };

export default async function AdminPage() {
  const actor = await requireActor();
  if (!can(actor.role, "course:update")) redirect("/dashboard");
  const courses = await listEditableCourses(actor);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className={badge}>Teaching</p>
          <h1 className="text-3xl font-black tracking-tight">Your courses</h1>
          <p className={muted}>Author, publish and report on the courses you own.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can(actor.role, "member:manage") && (
            <>
              <Link className={buttonQuiet} href="/admin/team">
                Team
              </Link>
              <Link className={buttonQuiet} href="/admin/audit">
                Audit log
              </Link>
            </>
          )}
          <Link className={button} href="/admin/courses/new">
            New course
          </Link>
        </div>
      </header>

      {courses.length === 0 ? (
        <div className={card}>
          <p className="font-semibold">No courses yet.</p>
          <p className={muted}>Create your first course, add lessons, then publish.</p>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {courses.map((course) => (
            <li key={course.id} className={card}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold">{course.title}</h2>
                  <p className={muted}>
                    {course.sections.reduce((n, s) => n + s.lessons.length, 0)} lessons · {course._count.enrollments} learners
                  </p>
                </div>
                <span className={badge}>{course.status}</span>
              </div>
              <Link className="mt-4 inline-block font-semibold text-accent" href={`/admin/courses/${course.id}`}>
                Open editor →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

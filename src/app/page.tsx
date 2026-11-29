import Link from "next/link";
import { listPublishedCourses } from "@/lib/services/courses";
import { formatMinor } from "@/lib/domain/money";
import { badge, button, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const courses = await listPublishedCourses({ q });

  return (
    <div className="space-y-10">
      <section className="max-w-3xl space-y-4">
        <p className={badge}>Multi-tenant LMS</p>
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl">Learn the thing. Prove the thing.</h1>
        <p className="text-lg text-muted">
          Structured courses, server-timed assessments, certificates anyone can verify, and a tutor that answers only
          from the course you are taking.
        </p>
        <form className="flex flex-wrap gap-2" action="/" method="get" role="search">
          <label htmlFor="q" className="sr-only">
            Search courses
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search courses…"
            className="min-w-64 flex-1 rounded-xl border border-line bg-white px-3 py-2.5 text-sm"
          />
          <button className={button} type="submit">
            Search
          </button>
        </form>
      </section>

      <section aria-labelledby="catalog-heading" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="catalog-heading" className="text-2xl font-bold">
            {q ? `Results for “${q}”` : "Published courses"}
          </h2>
          <p className={muted}>{courses.length} available</p>
        </div>
        {courses.length === 0 ? (
          <div className={card}>
            <p className="font-semibold">No courses match yet.</p>
            <p className={muted}>
              {q ? "Try a shorter search, or browse everything." : "Sign in as a teacher to publish the first course."}
            </p>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course) => (
              <li key={course.id}>
                <Link href={`/courses/${course.slug}`} className={`${card} block h-full transition hover:-translate-y-0.5`}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">{course.orgName}</p>
                  <h3 className="mt-2 text-lg font-bold">{course.title}</h3>
                  <p className={`${muted} mt-1 line-clamp-3`}>{course.summary || "Open the course to see the curriculum."}</p>
                  <dl className="mt-4 flex flex-wrap gap-4 text-xs text-muted">
                    <div>
                      <dt className="sr-only">Lessons</dt>
                      <dd>{course.lessons} lessons</dd>
                    </div>
                    <div>
                      <dt className="sr-only">Minutes</dt>
                      <dd>{course.minutes} min</dd>
                    </div>
                    <div>
                      <dt className="sr-only">Learners</dt>
                      <dd>{course.learners} learners</dd>
                    </div>
                  </dl>
                  <p className="mt-4 font-bold text-accent">
                    {course.priceCents === 0 ? "Free" : formatMinor(course.priceCents, course.currency)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

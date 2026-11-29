import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { createCourseAction } from "@/app/actions";
import { button, card, input, label, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "New course" };

export default async function NewCoursePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const actor = await requireActor();
  if (!can(actor.role, "course:create")) redirect("/dashboard");
  const { error } = await searchParams;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-black tracking-tight">New course</h1>
        <p className={muted}>Start with the outline. Lessons and quizzes come next.</p>
      </header>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <form action={createCourseAction} className={`${card} space-y-4`}>
        <div className="space-y-1">
          <label className={label} htmlFor="title">
            Title
          </label>
          <input className={input} id="title" name="title" required minLength={3} />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="summary">
            One-line summary
          </label>
          <input className={input} id="summary" name="summary" />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="description">
            Description
          </label>
          <textarea className={input} id="description" name="description" rows={5} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label className={label} htmlFor="price">
              Price (in your currency, 0 = free)
            </label>
            <input className={input} id="price" name="price" type="number" min={0} step="0.01" defaultValue={0} />
          </div>
          <div className="space-y-1">
            <label className={label} htmlFor="validityMonths">
              Certificate validity (months, blank = never expires)
            </label>
            <input className={input} id="validityMonths" name="validityMonths" type="number" min={1} />
          </div>
        </div>
        <button className={button} type="submit">
          Create draft
        </button>
      </form>
    </div>
  );
}

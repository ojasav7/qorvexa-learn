import Link from "next/link";
import { registerAction } from "@/app/actions";
import { button, card, input, label } from "@/components/prose";

export const metadata = { title: "Create your school" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-black tracking-tight">Create your school</h1>
        <p className="text-sm text-muted">You become the owner; you can invite instructors and learners next.</p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <form action={registerAction} className={`${card} space-y-4`}>
        <div className="space-y-1">
          <label className={label} htmlFor="orgName">
            Organization name
          </label>
          <input className={input} id="orgName" name="orgName" required minLength={2} />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="orgSlug">
            Workspace handle
          </label>
          <input className={input} id="orgSlug" name="orgSlug" required pattern="[a-z0-9-]+" placeholder="acme-learning" />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="name">
            Your name
          </label>
          <input className={input} id="name" name="name" required />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="email">
            Email
          </label>
          <input className={input} id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="password">
            Password (8+ characters)
          </label>
          <input className={input} id="password" name="password" type="password" minLength={8} autoComplete="new-password" required />
        </div>
        <button className={`${button} w-full`} type="submit">
          Create workspace
        </button>
      </form>
      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link className="font-semibold text-accent" href="/login">
          Sign in
        </Link>
        .
      </p>
    </div>
  );
}

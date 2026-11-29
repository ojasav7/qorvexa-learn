import Link from "next/link";
import { loginAction } from "@/app/actions";
import { button, card, input, label } from "@/components/prose";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1 className="text-3xl font-black tracking-tight">Sign in</h1>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <form action={loginAction} className={`${card} space-y-4`}>
        <div className="space-y-1">
          <label className={label} htmlFor="email">
            Email
          </label>
          <input className={input} id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-1">
          <label className={label} htmlFor="password">
            Password
          </label>
          <input className={input} id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className={`${button} w-full`} type="submit">
          Sign in
        </button>
      </form>
      <p className="text-sm text-muted">
        New here?{" "}
        <Link className="font-semibold text-accent" href="/register">
          Create an organization
        </Link>
        .
      </p>
      <p className="text-xs text-muted">
        Demo seed: <code>admin@demo.test</code> / <code>Demo1234!</code> after <code>npm run seed</code>.
      </p>
    </div>
  );
}

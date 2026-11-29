import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { currentActor } from "@/lib/auth-server";
import { logoutAction } from "./actions";

export const metadata: Metadata = {
  title: { default: "Qorvexa Learn", template: "%s · Qorvexa Learn" },
  description: "A multi-tenant LMS with authoring, assessments, certificates, SCORM, xAPI and a grounded course tutor.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  return (
    <html lang="en">
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
        >
          Skip to content
        </a>
        <header className="border-b border-line bg-white/80 backdrop-blur">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
            <Link href="/" className="text-lg font-black tracking-tight">
              Qorvexa<span className="text-accent">Learn</span>
            </Link>
            <div className="flex items-center gap-4 text-sm font-medium">
              <Link href="/" className="hover:text-accent">
                Catalog
              </Link>
              {actor ? (
                <>
                  <Link href="/dashboard" className="hover:text-accent">
                    My learning
                  </Link>
                  <Link href="/review" className="hover:text-accent">
                    Review
                  </Link>
                  {(actor.role === "owner" || actor.role === "admin" || actor.role === "instructor") && (
                    <Link href="/admin" className="hover:text-accent">
                      Teach
                    </Link>
                  )}
                  <span className="hidden text-muted sm:inline">{actor.name}</span>
                  <form action={logoutAction}>
                    <button type="submit" className="rounded-lg border border-line px-3 py-1.5 hover:bg-accent-soft">
                      Sign out
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <Link href="/login" className="hover:text-accent">
                    Sign in
                  </Link>
                  <Link href="/register" className="rounded-lg bg-accent px-3 py-1.5 text-white hover:opacity-90">
                    Create account
                  </Link>
                </>
              )}
            </div>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl px-4 py-10">
          {children}
        </main>
        <footer className="mx-auto max-w-6xl px-4 py-10 text-sm text-muted">
          Qorvexa Learn · SCORM 1.2 · xAPI · WCAG 2.2 AA in mind
        </footer>
      </body>
    </html>
  );
}

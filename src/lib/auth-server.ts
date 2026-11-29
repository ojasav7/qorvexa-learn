import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveSession, type Actor } from "@/lib/services/accounts";
import { cookieOptions, SESSION_COOKIE } from "@/lib/session";

/** Reads the session cookie on the server. Every page/route starts here. */
export async function currentActor(): Promise<Actor | null> {
  const store = await cookies();
  return resolveSession(store.get(SESSION_COOKIE)?.value);
}

export async function requireActor(): Promise<Actor> {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  return actor;
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions(process.env.APP_ORIGIN));
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

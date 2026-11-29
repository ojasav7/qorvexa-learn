import { cookies } from "next/headers";
import { resolveSession, type Actor } from "@/lib/services/accounts";
import { SESSION_COOKIE } from "@/lib/session";

export async function apiActor(): Promise<Actor | null> {
  const store = await cookies();
  return resolveSession(store.get(SESSION_COOKIE)?.value);
}

export function unauthorized(): Response {
  return Response.json({ error: "Sign in required." }, { status: 401 });
}

export function forbidden(message = "You do not have permission to do that."): Response {
  return Response.json({ error: message }, { status: 403 });
}

export function badRequest(message: string): Response {
  return Response.json({ error: message }, { status: 400 });
}

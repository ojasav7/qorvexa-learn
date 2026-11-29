import { timingSafeEqual } from "node:crypto";
import { processOutbox } from "@/lib/services/interop";

export const dynamic = "force-dynamic";

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (!header) return false;
  const given = Buffer.from(header);
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

export async function POST(request: Request) {
  if (!process.env.CRON_SECRET) {
    return Response.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  if (!authorized(request.headers.get("x-cron-secret"))) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  return Response.json(await processOutbox());
}

import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, database: "up", time: new Date().toISOString() });
  } catch {
    return Response.json({ ok: false, database: "down" }, { status: 503 });
  }
}

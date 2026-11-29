import { can } from "@/lib/domain/access";
import { importLearners } from "@/lib/services/admin";
import { apiActor, badRequest, forbidden, unauthorized } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

/**
 * The only place one-time temporary passwords are returned. The HTML form uses
 * the same service but discards them, so they are never rendered into a page or
 * written to logs.
 */
export async function POST(request: Request) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  if (!can(actor.role, "member:manage")) return forbidden();
  let body: { csv?: unknown; courseId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return badRequest("Invalid JSON body.");
  }
  if (typeof body.csv !== "string") return badRequest("csv string required.");
  const result = await importLearners(actor, body.csv, {
    courseId: typeof body.courseId === "string" ? body.courseId : undefined,
  });
  return Response.json(result, { headers: { "cache-control": "private, no-store" } });
}

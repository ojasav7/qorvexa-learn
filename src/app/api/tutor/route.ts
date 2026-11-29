import { ServiceError } from "@/lib/services/accounts";
import { askTutor } from "@/lib/services/tutor";
import { apiActor, badRequest, unauthorized } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  let body: { courseId?: unknown; question?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return badRequest("Invalid JSON body.");
  }
  if (typeof body.courseId !== "string" || typeof body.question !== "string") return badRequest("courseId and question are required.");
  try {
    return Response.json(await askTutor(actor, body.courseId, body.question));
  } catch (error) {
    const status = error instanceof ServiceError ? error.status : 500;
    return Response.json({ error: error instanceof Error ? error.message : "Tutor failed." }, { status });
  }
}

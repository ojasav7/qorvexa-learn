import { apiActor, badRequest, unauthorized } from "@/lib/api-auth";
import { getScormRuntime, setScormCmi } from "@/lib/services/interop";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  const { registrationId } = await params;
  try {
    return Response.json(await getScormRuntime(actor, registrationId));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Not found." }, { status: 404 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ registrationId: string }> }) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  const { registrationId } = await params;
  let body: { cmi?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return badRequest("Invalid JSON body.");
  }
  if (!body.cmi || typeof body.cmi !== "object") return badRequest("cmi object required.");
  try {
    return Response.json(await setScormCmi(actor, registrationId, body.cmi as Record<string, string>));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 400;
    return Response.json({ error: error instanceof Error ? error.message : "Invalid CMI." }, { status });
  }
}

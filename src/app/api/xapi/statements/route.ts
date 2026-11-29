import { ServiceError } from "@/lib/services/accounts";
import { listStatements, storeStatement } from "@/lib/services/interop";
import { apiActor, badRequest, unauthorized } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  try {
    return Response.json({ statements: await listStatements(actor) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Failed." }, { status: 403 });
  }
}

export async function POST(request: Request) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  let statement: unknown;
  try {
    statement = await request.json();
  } catch {
    return badRequest("Invalid JSON body.");
  }
  try {
    return Response.json(await storeStatement(actor, statement), { status: 201 });
  } catch (error) {
    const status = error instanceof ServiceError ? error.status : 400;
    return Response.json({ error: error instanceof Error ? error.message : "Invalid statement." }, { status });
  }
}

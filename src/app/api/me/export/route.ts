import { apiActor, unauthorized } from "@/lib/api-auth";
import { exportMyData } from "@/lib/services/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  const data = await exportMyData(actor);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="my-data-${actor.id}.json"`,
      "cache-control": "private, no-store",
    },
  });
}

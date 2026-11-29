import { apiActor, unauthorized } from "@/lib/api-auth";
import { exportCourseCsv } from "@/lib/services/admin";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const actor = await apiActor();
  if (!actor) return unauthorized();
  const { courseId } = await params;
  try {
    const csv = await exportCourseCsv(actor, courseId);
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="course-${courseId}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Failed." }, { status: 403 });
  }
}

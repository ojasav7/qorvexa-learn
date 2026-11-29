import { ServiceError } from "@/lib/services/accounts";
import { handlePaymentWebhook } from "@/lib/services/interop";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-lms-signature");
  try {
    return Response.json(await handlePaymentWebhook(rawBody, signature));
  } catch (error) {
    const status = error instanceof ServiceError ? error.status : 400;
    return Response.json({ error: error instanceof Error ? error.message : "Invalid webhook." }, { status });
  }
}

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { canManageCourse, sameOrg } from "@/lib/domain/access";
import { safeRelativePath, parseScormManifest, scormAssetPath } from "@/lib/domain/scorm";
import { statementCompleted, validateXapiStatement } from "@/lib/domain/xapi";
import { parseJson, toJson } from "@/lib/json";
import { requirePermission, ServiceError, type Actor } from "./accounts";
import { completeLesson } from "./learning";

// ── xAPI / LRS ───────────────────────────────────────────────────────────────

export async function storeStatement(actor: Actor, input: unknown) {
  const validation = validateXapiStatement(input);
  if (!validation.ok) throw new ServiceError(validation.errors.join("; "), 400);
  const statement = input as {
    id?: string;
    actor: object;
    verb: { id: string };
    object: { id: string };
    result?: object;
    context?: object;
  };
  const statementId = typeof statement.id === "string" && statement.id.trim() ? statement.id.trim() : `urn:lms:${randomBytes(16).toString("hex")}`;
  try {
    const row = await prisma.xapiStatement.create({
      data: {
        orgId: actor.orgId,
        statementId,
        actor: toJson(statement.actor),
        verb: statement.verb.id,
        object: toJson(statement.object),
        result: statement.result ? toJson(statement.result) : null,
        context: statement.context ? toJson(statement.context) : null,
      },
    });
    return { stored: true as const, id: row.id, statementId, duplicate: false };
  } catch {
    return { stored: true as const, id: null, statementId, duplicate: true };
  }
}

export async function listStatements(actor: Actor, limit = 50) {
  requirePermission(actor, "report:read");
  return prisma.xapiStatement.findMany({ where: { orgId: actor.orgId }, orderBy: { storedAt: "desc" }, take: Math.min(200, limit) });
}

/** A completed xAPI statement against a lesson completes that lesson (manual rule). */
export async function applyStatementToProgress(actor: Actor, lessonId: string, input: unknown) {
  const stored = await storeStatement(actor, input);
  const statement = input as { verb: { id: string }; result?: string };
  const verb = statement.verb.id;
  if (statementCompleted({ verb, result: statement.result ? JSON.stringify(statement.result) : null })) {
    await completeLesson(actor, lessonId, { manual: true });
  }
  return stored;
}

// ── SCORM 1.2 ────────────────────────────────────────────────────────────────

const CMI_ALLOWLIST = new Set([
  "cmi.core.lesson_status",
  "cmi.core.score.raw",
  "cmi.core.score.min",
  "cmi.core.score.max",
  "cmi.core.session_time",
  "cmi.suspend_data",
  "cmi.core.lesson_location",
  "cmi.core.exit",
]);

export async function importScormPackage(
  actor: Actor,
  input: { courseId: string; lessonId?: string | null; manifestXml: string },
) {
  const course = await prisma.course.findUnique({ where: { id: input.courseId } });
  if (!course || !sameOrg(course.orgId, actor.orgId)) throw new ServiceError("Course not found.", 404);
  if (!canManageCourse(actor.role, actor.id, course.instructorId)) throw new ServiceError("Not your course.", 403);
  const manifest = parseScormManifest(input.manifestXml);
  if (!manifest) throw new ServiceError("That is not a SCORM 1.2 manifest.", 400);
  if (!manifest.launchHref) throw new ServiceError("The manifest has no launchable SCO.", 400);

  const registration = await prisma.scormRegistration.create({
    data: {
      orgId: actor.orgId,
      userId: actor.id,
      courseId: input.courseId,
      lessonId: input.lessonId ?? null,
      packageTitle: manifest.title,
      manifest: toJson(manifest),
    },
  });
  return { registration, manifest };
}

/**
 * SCORM 1.2 runtime data. Only the small standard CMI surface is writable and
 * suspend_data is capped, so a SCO cannot use the LRS as a file store.
 */
export async function setScormCmi(actor: Actor, registrationId: string, patch: Record<string, string>) {
  const registration = await prisma.scormRegistration.findUnique({ where: { id: registrationId } });
  if (!registration || !sameOrg(registration.orgId, actor.orgId)) throw new ServiceError("Registration not found.", 404);
  const cmi = parseJson<Record<string, string>>(registration.cmi, {});
  for (const [key, value] of Object.entries(patch)) {
    if (!CMI_ALLOWLIST.has(key)) throw new ServiceError(`CMI element "${key}" is not writable.`, 400);
    if (typeof value !== "string" || value.length > 20_000) throw new ServiceError(`Invalid value for "${key}".`, 400);
    cmi[key] = value;
  }
  const status = cmi["cmi.core.lesson_status"];
  const scoreRaw = Number(cmi["cmi.core.score.raw"]);
  const completed = status === "completed" || status === "passed";
  await prisma.scormRegistration.update({
    where: { id: registrationId },
    data: {
      cmi: toJson(cmi),
      completedAt: completed ? registration.completedAt ?? new Date() : registration.completedAt,
      score: Number.isFinite(scoreRaw) ? Math.round(scoreRaw) : registration.score,
    },
  });
  if (completed && registration.lessonId) {
    try {
      await completeLesson(actor, registration.lessonId, { manual: true });
    } catch {
      // Progress errors must not lose the CMI commit the SCO just made.
    }
  }
  return { cmi, completed };
}

export async function getScormRuntime(actor: Actor, registrationId: string) {
  const registration = await prisma.scormRegistration.findUnique({ where: { id: registrationId } });
  if (!registration || !sameOrg(registration.orgId, actor.orgId)) throw new ServiceError("Registration not found.", 404);
  const manifest = parseJson<{ launchHref: string | null }>(registration.manifest, { launchHref: null });
  const packageBase = process.env.SCORM_PACKAGE_ORIGIN ?? "";
  return {
    registration,
    cmi: parseJson<Record<string, string>>(registration.cmi, {}),
    launchHref: manifest.launchHref,
    // Package bytes live on a separate origin; serving SCO JavaScript from the
    // LMS origin would be an XSS hole. Without it the UI says so explicitly.
    launchUrl: packageBase && manifest.launchHref ? scormAssetPath(packageBase, manifest.launchHref) : null,
    packageOriginConfigured: Boolean(packageBase),
  };
}

export function safeScormAsset(requested: string): string | null {
  return safeRelativePath(requested) ? requested : null;
}

// ── Payments ─────────────────────────────────────────────────────────────────

type PaymentEvent = {
  id: string;
  type: "payment.paid" | "payment.refunded";
  data: { userId: string; courseId: string; amountCents: number; currency?: string; paymentId?: string };
};

/** HMAC-SHA256 over the raw body; a missing secret is only tolerated in dev. */
export function verifyPaymentSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = Buffer.from(signature);
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Signed, replay-protected, idempotent payment webhook. */
export async function handlePaymentWebhook(rawBody: string, signature: string | null) {
  if (!verifyPaymentSignature(rawBody, signature)) throw new ServiceError("Invalid webhook signature.", 401);
  let event: PaymentEvent;
  try {
    event = JSON.parse(rawBody) as PaymentEvent;
  } catch {
    throw new ServiceError("Invalid JSON body.", 400);
  }
  if (!event.id || !event.type || !event.data?.userId || !event.data?.courseId) throw new ServiceError("Missing event fields.", 400);

  try {
    await prisma.webhookEvent.create({ data: { provider: "stripe", eventId: event.id, payload: rawBody } });
  } catch {
    return { duplicate: true as const };
  }

  if (event.type === "payment.paid") {
    const payment = await prisma.payment.create({
      data: {
        orgId: (await prisma.course.findUniqueOrThrow({ where: { id: event.data.courseId } })).orgId,
        userId: event.data.userId,
        courseId: event.data.courseId,
        amountCents: Math.max(0, Math.round(event.data.amountCents)),
        currency: (event.data.currency ?? "USD").toUpperCase().slice(0, 3),
        providerId: event.id,
        status: "paid",
      },
    });
    await prisma.enrollment.upsert({
      where: { userId_courseId: { userId: event.data.userId, courseId: event.data.courseId } },
      create: { orgId: payment.orgId, userId: event.data.userId, courseId: event.data.courseId, source: "purchase" },
      update: { status: "active" },
    });
    return { duplicate: false as const, payment };
  }

  const payment = event.data.paymentId
    ? await prisma.payment.findUnique({ where: { id: event.data.paymentId } })
    : await prisma.payment.findFirst({ where: { userId: event.data.userId, courseId: event.data.courseId, status: "paid" } });
  if (payment) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "refunded" } });
    await prisma.enrollment.updateMany({ where: { userId: event.data.userId, courseId: event.data.courseId }, data: { status: "refunded" } });
  }
  return { duplicate: false as const, refunded: Boolean(payment) };
}

// ── Outbox ───────────────────────────────────────────────────────────────────

export async function enqueue(type: string, payload: unknown): Promise<void> {
  await prisma.outbox.create({ data: { type, payload: toJson(payload) } });
}

/** Cron worker: idempotent by claiming only pending, due rows. */
export async function processOutbox(limit = 50): Promise<{ sent: number; failed: number; dead: number }> {
  const rows = await prisma.outbox.findMany({
    where: { status: "pending", nextAttemptAt: { lte: new Date() } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let sent = 0;
  let failed = 0;
  let dead = 0;
  for (const row of rows) {
    try {
      // Email adapter seam: no provider configured → log only.
      if (process.env.RESEND_API_KEY) {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({
            from: process.env.RESEND_FROM_EMAIL || "noreply@example.com",
            to: JSON.parse(row.payload).email ?? "learner@example.com",
            subject: row.type,
            text: row.payload,
          }),
        });
      }
      await prisma.outbox.update({ where: { id: row.id }, data: { status: "sent" } });
      sent += 1;
    } catch {
      const attempts = row.attempts + 1;
      await prisma.outbox.update({
        where: { id: row.id },
        data: {
          attempts,
          status: attempts >= 5 ? "dead" : "pending",
          nextAttemptAt: new Date(Date.now() + attempts * 60_000),
        },
      });
      if (attempts >= 5) dead += 1;
      else failed += 1;
    }
  }
  return { sent, failed, dead };
}

import { prisma } from "@/lib/db";
import { toJson } from "@/lib/json";

export type AuditInput = {
  orgId: string;
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  meta?: Record<string, unknown>;
};

/** Best-effort audit trail: a failed audit write must not roll back the mutation. */
export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        orgId: input.orgId,
        actorId: input.actorId,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        meta: input.meta ? toJson(input.meta) : null,
      },
    });
  } catch (error) {
    console.error("[audit] write failed", error);
  }
}

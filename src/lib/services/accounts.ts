import { prisma } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { hashSessionToken, newSessionToken, sessionExpiry } from "@/lib/session";
import { can, isRole, sameOrg, type Role, type Action } from "@/lib/domain/access";
import { writeAudit } from "./audit";

export type Actor = { id: string; orgId: string; email: string; name: string; role: string };

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function requirePermission(actor: Actor, action: Action): void {
  if (!can(actor.role, action)) throw new ServiceError("You do not have permission to do that.", 403);
}

function actorFromUser(user: { id: string; orgId: string; email: string; name: string; role: string }): Actor {
  return { id: user.id, orgId: user.orgId, email: user.email, name: user.name, role: user.role };
}

export async function registerOrg(input: {
  orgName: string;
  orgSlug: string;
  name: string;
  email: string;
  password: string;
}): Promise<Actor> {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ServiceError("An account with that email already exists.", 409);
  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      org: { create: { name: input.orgName.trim(), slug: input.orgSlug.trim().toLowerCase() } },
      email,
      name: input.name.trim(),
      passwordHash,
      role: "owner",
    },
  });
  await writeAudit({ orgId: user.orgId, actorId: user.id, action: "org.created", entity: "organization", entityId: user.orgId });
  return actorFromUser(user);
}

export async function authenticate(email: string, password: string): Promise<Actor | null> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !user.active) return null;
  return (await verifyPassword(password, user.passwordHash)) ? actorFromUser(user) : null;
}

/** Issues a session and returns the raw token (cookie value). */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = sessionExpiry();
  await prisma.session.create({ data: { tokenHash: hashSessionToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

export async function resolveSession(token: string | undefined): Promise<Actor | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt.getTime() < Date.now() || !session.user.active) return null;
  return actorFromUser(session.user);
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
}

export async function createUser(
  actor: Actor,
  input: { email: string; name: string; role: string; password: string },
): Promise<Actor> {
  requirePermission(actor, "member:manage");
  if (!isRole(input.role)) throw new ServiceError("Unknown role.", 400);
  if (input.role === "owner" && actor.role !== "owner") throw new ServiceError("Only an owner can create another owner.", 403);
  const email = input.email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) throw new ServiceError("That email is already in use.", 409);
  const user = await prisma.user.create({
    data: {
      orgId: actor.orgId,
      email,
      name: input.name.trim() || email,
      role: input.role,
      passwordHash: await hashPassword(input.password),
    },
  });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "member.created", entity: "user", entityId: user.id, meta: { role: user.role } });
  return actorFromUser(user);
}

export async function listUsers(actor: Actor): Promise<Actor[]> {
  requirePermission(actor, "member:manage");
  const users = await prisma.user.findMany({ where: { orgId: actor.orgId }, orderBy: { createdAt: "asc" } });
  return users.map(actorFromUser);
}

export async function updateMemberRole(actor: Actor, userId: string, role: Role): Promise<void> {
  requirePermission(actor, "member:manage");
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target || !sameOrg(target.orgId, actor.orgId)) throw new ServiceError("Member not found.", 404);
  if (target.role === "owner" && actor.role !== "owner") throw new ServiceError("Only an owner can change an owner.", 403);
  if (role === "owner" && actor.role !== "owner") throw new ServiceError("Only an owner can grant ownership.", 403);
  await prisma.user.update({ where: { id: userId }, data: { role } });
  await writeAudit({ orgId: actor.orgId, actorId: actor.id, action: "member.role_changed", entity: "user", entityId: userId, meta: { from: target.role, to: role } });
}

/** Instructor/TA lookup used by course ownership checks. */
export async function findActorInOrg(orgId: string, userId: string): Promise<Actor | null> {
  const user = await prisma.user.findFirst({ where: { id: userId, orgId } });
  return user ? actorFromUser(user) : null;
}

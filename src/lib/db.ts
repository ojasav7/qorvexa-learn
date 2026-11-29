import { PrismaClient } from "@prisma/client";

// One client per process. Next's dev reloader would otherwise open a new pool
// on every edit.
const globalForPrisma = globalThis as unknown as { lmsPrisma?: PrismaClient };

export const prisma = globalForPrisma.lmsPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.lmsPrisma = prisma;

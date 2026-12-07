import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

export type AuditInput = {
  action: string;
  actorId?: string | null;
  companyId?: string | null;
  targetType?: string;
  targetId?: string;
  propertyId?: string;
  meta?: Prisma.InputJsonValue;
  ip?: string | null;
};

/** Append-only record of sensitive actions. Never store secrets or tokens in `meta`. */
export async function audit(input: AuditInput, tx: Prisma.TransactionClient = db) {
  await tx.auditLog.create({
    data: {
      action: input.action,
      actorId: input.actorId ?? null,
      companyId: input.companyId ?? null,
      targetType: input.targetType,
      targetId: input.targetId,
      propertyId: input.propertyId,
      meta: input.meta,
      ip: input.ip ?? null,
    },
  });
}

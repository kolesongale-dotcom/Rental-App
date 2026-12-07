import "server-only";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, type StaffContext } from "./context";
import { canProperty } from "./authorize";
import { PROPERTY_SCOPED_MODELS, isScopedModel, targetPropertyId, withScope } from "./scope-rules";

const READ_OR_FILTER = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);
const CREATES = new Set(["create", "createMany", "createManyAndReturn", "upsert"]);

function checkWrite(ctx: StaffContext, model: string, data: unknown) {
  if (model === "Property") {
    if (!ctx.propertyScope.all) throw new ForbiddenError("Only users with access to all properties can add properties.");
    return;
  }
  const target = targetPropertyId(data);
  if (target !== undefined && !canProperty(ctx, target)) throw new NotFoundError();
}

/**
 * A Prisma client that can only see and change rows in the caller's company
 * and accessible properties. It fails closed: any model that is not listed
 * in PROPERTY_SCOPED_MODELS throws, so property data cannot be read through
 * an unscoped path by accident.
 */
export function scopedDb(ctx: StaffContext) {
  return db.$extends({
    name: "property-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!isScopedModel(model)) {
            throw new Error(`scopedDb: model ${model} is not property-scoped; use a dedicated data function.`);
          }
          const scope = PROPERTY_SCOPED_MODELS[model](ctx);
          const a = (args ?? {}) as Record<string, unknown>;

          if (CREATES.has(operation)) {
            const payload = operation === "upsert" ? a.create : a.data;
            for (const item of Array.isArray(payload) ? payload : [payload]) {
              checkWrite(ctx, model, item);
              if (model === "Property" && item && typeof item === "object") {
                (item as Record<string, unknown>).companyId = ctx.companyId;
              }
            }
          }
          if (operation.startsWith("update") || operation === "upsert") {
            const data = operation === "upsert" ? a.update : a.data;
            if (model === "Unit") checkWrite(ctx, model, data);
            if (model === "Property" && data && typeof data === "object" && "companyId" in data) {
              throw new ForbiddenError("A property cannot be moved to another company.");
            }
          }
          if (READ_OR_FILTER.has(operation)) {
            a.where = withScope(a.where as Record<string, unknown> | undefined, scope);
          } else if (!CREATES.has(operation)) {
            throw new Error(`scopedDb: operation ${operation} is not supported.`);
          }
          return query(a as typeof args);
        },
      },
    },
  });
}

export type ScopedDb = ReturnType<typeof scopedDb>;

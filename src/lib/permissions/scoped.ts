import "server-only";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, type StaffContext } from "./context";
import { canProperty } from "./authorize";
import { CREATE_RULES, HAS_COMPANY_ID, PROPERTY_SCOPED_MODELS, isScopedModel, targetPropertyId, withScope, type ScopedModel } from "./scope-rules";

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

function checkCreate(ctx: StaffContext, model: ScopedModel, item: unknown) {
  const rule = CREATE_RULES[model];
  if (rule === "parent") {
    throw new Error(`scopedDb: create ${model} nested under its parent, not directly.`);
  }
  if (rule === "all-properties" && !ctx.propertyScope.all) {
    throw new ForbiddenError("Only users with access to all properties can add properties.");
  }
  if (rule === "property") {
    const target = targetPropertyId(item);
    if (target === undefined || !canProperty(ctx, target)) throw new NotFoundError();
  }
  if (HAS_COMPANY_ID.has(model) && item && typeof item === "object") {
    (item as Record<string, unknown>).companyId = ctx.companyId;
  }
}

function checkUpdate(ctx: StaffContext, model: ScopedModel, data: unknown) {
  if (!data || typeof data !== "object") return;
  if (HAS_COMPANY_ID.has(model) && "companyId" in data) {
    throw new ForbiddenError("A record cannot be moved to another company.");
  }
  if (CREATE_RULES[model] === "property") {
    const target = targetPropertyId(data);
    if (target !== undefined && !canProperty(ctx, target)) throw new NotFoundError();
  }
}

/**
 * A Prisma client that can only see and change rows in the caller's company
 * and accessible properties. It fails closed: any model that is not listed
 * in PROPERTY_SCOPED_MODELS throws, so property data cannot be read through
 * an unscoped path by accident. Child rows (invoice lines, lease tenants...)
 * are created only through their scoped parent.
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
            for (const item of Array.isArray(payload) ? payload : [payload]) checkCreate(ctx, model, item);
          }
          if (operation.startsWith("update") || operation === "upsert") {
            checkUpdate(ctx, model, operation === "upsert" ? a.update : a.data);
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

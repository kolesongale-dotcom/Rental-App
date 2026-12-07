import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { GLOBAL_MODELS, PROPERTY_SCOPED_MODELS, targetPropertyId, withScope } from "@/lib/permissions/scope-rules";

describe("scope rules", () => {
  it("every Prisma model is classified as property-scoped or global (fail closed for new models)", () => {
    const classified = new Set<string>([...Object.keys(PROPERTY_SCOPED_MODELS), ...GLOBAL_MODELS]);
    for (const model of Object.values(Prisma.ModelName)) expect(classified.has(model), model).toBe(true);
  });

  it("restricted scope filters by company and property ids", () => {
    const where = PROPERTY_SCOPED_MODELS.Property({ companyId: "c1", propertyScope: { all: false, ids: ["A"] } });
    expect(where).toEqual({ companyId: "c1", id: { in: ["A"] } });
    const unit = PROPERTY_SCOPED_MODELS.Unit({ companyId: "c1", propertyScope: { all: false, ids: [] } });
    expect(unit).toEqual({ property: { companyId: "c1" }, propertyId: { in: [] } });
  });

  it("withScope keeps unique keys and appends to AND", () => {
    expect(withScope({ id: "x", AND: { a: 1 } }, { b: 2 })).toEqual({ id: "x", AND: [{ a: 1 }, { b: 2 }] });
    expect(withScope(undefined, { b: 2 })).toEqual({ AND: [{ b: 2 }] });
  });

  it("detects property targets in unit writes", () => {
    expect(targetPropertyId({ propertyId: "B" })).toBe("B");
    expect(targetPropertyId({ property: { connect: { id: "B" } } })).toBe("B");
    expect(targetPropertyId({ property: { create: {} } })).toBe("__nested_property_write__");
    expect(targetPropertyId({ name: "x" })).toBeUndefined();
  });
});

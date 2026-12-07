/**
 * Brief §8.3: a user restricted to Property A cannot read or change Property B
 * by URL (page loader), by API (route handlers), by list endpoint, or by
 * server-side action/data function.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { getProperty, getUnit, listProperties, listUnits, updateProperty } from "@/server/portfolio";
import PropertyPage from "@/app/(staff)/lt/properties/[id]/page";
import LtDashboardPage from "@/app/(staff)/lt/page";
import { GET as listPropertiesApi } from "@/app/api/properties/route";
import { GET as getPropertyApi, PATCH as patchPropertyApi } from "@/app/api/properties/[id]/route";
import { GET as listUnitsApi } from "@/app/api/units/route";
import { buildWorld, isNotFound, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let ctxA: StaffContext;
let tokenA: string;
let ctxOwner: StaffContext;

const req = (path: string, token: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new NextRequest(`http://localhost:3100${path}`, {
    method: init.method,
    body: init.body,
    headers: { cookie: `rp_staff=${token}`, host: "localhost:3100", ...init.headers },
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: ctxOwner } = await signIn(w.owner.id));
  ({ ctx: ctxA, token: tokenA } = await signIn(w.managerA.id)); // jar now holds manager A's cookie
});

describe("list endpoints", () => {
  it("data layer lists only Property A", async () => {
    expect((await listProperties(ctxA)).map((p) => p.id)).toEqual([w.propA.id]);
    expect((await listUnits(ctxA)).map((u) => u.id)).toEqual([w.unitA.id]);
    expect((await listUnits(ctxA, { kind: "short_term" })).length).toBe(0);
  });

  it("owner sees both", async () => {
    expect((await listProperties(ctxOwner)).length).toBe(2);
  });

  it("GET /api/properties returns only Property A", async () => {
    const res = await listPropertiesApi(req("/api/properties", tokenA));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((p: { id: string }) => p.id)).toEqual([w.propA.id]);
  });

  it("GET /api/units returns only Property A units, and filtering by B is a 404", async () => {
    const all = await (await listUnitsApi(req("/api/units", tokenA))).json();
    expect(all.data.map((u: { id: string }) => u.id)).toEqual([w.unitA.id]);
    const byB = await listUnitsApi(req(`/api/units?propertyId=${w.propB.id}`, tokenA));
    expect(byB.status).toBe(404);
  });

  it("dashboard ignores a ?property= pointing at Property B", async () => {
    // Renders (does not throw) and falls back to the user's own scope.
    await expect(LtDashboardPage({ searchParams: Promise.resolve({ property: w.propB.id }) })).resolves.toBeTruthy();
  });

  it("API requires a session", async () => {
    const res = await listPropertiesApi(new NextRequest("http://localhost:3100/api/properties"));
    expect(res.status).toBe(401);
  });
});

describe("by URL (page loader)", () => {
  it("opening Property A works", async () => {
    await expect(PropertyPage(params(w.propA.id))).resolves.toBeTruthy();
  });

  it("opening Property B renders 404", async () => {
    const err = await PropertyPage(params(w.propB.id)).catch((e) => e);
    expect(isNotFound(err)).toBe(true);
  });

  it("a made-up id renders 404 too (same response, no existence leak)", async () => {
    const err = await PropertyPage(params("does-not-exist")).catch((e) => e);
    expect(isNotFound(err)).toBe(true);
  });
});

describe("by API (route handlers)", () => {
  it("GET /api/properties/B is 404, A is 200", async () => {
    expect((await getPropertyApi(req(`/api/properties/${w.propB.id}`, tokenA), params(w.propB.id))).status).toBe(404);
    expect((await getPropertyApi(req(`/api/properties/${w.propA.id}`, tokenA), params(w.propA.id))).status).toBe(200);
  });

  it("PATCH /api/properties/B is 404 and B is unchanged", async () => {
    const res = await patchPropertyApi(
      req(`/api/properties/${w.propB.id}`, tokenA, {
        method: "PATCH",
        headers: { origin: "http://localhost:3100", "content-type": "application/json" },
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      params(w.propB.id),
    );
    expect(res.status).toBe(404);
    expect((await db.property.findUniqueOrThrow({ where: { id: w.propB.id } })).name).toBe("Bravo Cottage");
  });

  it("PATCH on Property A works for the manager", async () => {
    const res = await patchPropertyApi(
      req(`/api/properties/${w.propA.id}`, tokenA, {
        method: "PATCH",
        headers: { origin: "http://localhost:3100", "content-type": "application/json" },
        body: JSON.stringify({ name: "Alpha House (renamed)" }),
      }),
      params(w.propA.id),
    );
    expect(res.status).toBe(200);
    expect((await db.property.findUniqueOrThrow({ where: { id: w.propA.id } })).name).toBe("Alpha House (renamed)");
  });

  it("PATCH from another site is blocked (CSRF)", async () => {
    const res = await patchPropertyApi(
      req(`/api/properties/${w.propA.id}`, tokenA, {
        method: "PATCH",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ name: "x" }),
      }),
      params(w.propA.id),
    );
    expect(res.status).toBe(403);
  });
});

describe("by action / data function", () => {
  it("reading B throws NotFound", async () => {
    await expect(getProperty(ctxA, w.propB.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getUnit(ctxA, w.unitB.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("updating B throws NotFound and changes nothing", async () => {
    await expect(updateProperty(ctxA, w.propB.id, { name: "Nope" })).rejects.toBeInstanceOf(NotFoundError);
    expect((await db.property.findUniqueOrThrow({ where: { id: w.propB.id } })).name).toBe("Bravo Cottage");
  });

  it("scopedDb blocks direct writes to B", async () => {
    const s = scopedDb(ctxA);
    await expect(s.property.update({ where: { id: w.propB.id }, data: { name: "x" } })).rejects.toThrow();
    expect((await s.property.updateMany({ data: { notes: "bulk" } })).count).toBe(1); // only A
    expect((await db.property.findUniqueOrThrow({ where: { id: w.propB.id } })).notes).toBeNull();
    await expect(s.unit.create({ data: { propertyId: w.propB.id, name: "Sneaky", slug: "sneaky", kind: "long_term" } })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.unit.update({ where: { id: w.unitA.id }, data: { propertyId: w.propB.id } })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.unit.delete({ where: { id: w.unitB.id } })).rejects.toThrow();
    expect(await s.unit.count()).toBe(1);
  });

  it("a restricted user cannot create properties", async () => {
    await expect(
      scopedDb(ctxA).property.create({ data: { companyId: w.company.id, name: "New", slug: "new", address1: "x", city: "x", state: "PA", zip: "1" } }),
    ).rejects.toThrow(/all properties/);
  });

  it("scopedDb fails closed for models that are not property-scoped", async () => {
    // user is reachable on the client type, but the extension refuses it at runtime
    await expect(scopedDb(ctxA).user.findMany()).rejects.toThrow(/not property-scoped/);
  });

  it("a user with no properties sees nothing", async () => {
    const { ctx } = await signIn(w.staffNone.id);
    expect(await listProperties(ctx)).toEqual([]);
    expect(await listUnits(ctx)).toEqual([]);
    await expect(getProperty(ctx, w.propA.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

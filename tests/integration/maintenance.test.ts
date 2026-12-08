/**
 * Maintenance tickets: status flow (OpenKOS), blocking a unit and releasing
 * it when the last blocking ticket closes, assignment rules, soft delete and
 * property isolation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { todayIn } from "@/lib/dates";
import { createTenant } from "@/server/lt/tenants";
import { createLease } from "@/server/lt/leases";
import { assignableStaff, assignTicket, changeTicketStatus, createTicket, deleteTicket, getTicket, ticketTable, updateTicket } from "@/server/lt/maintenance";
import { createUnit } from "@/server/portfolio";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let staffNone: StaffContext;
let unitA: string;
let unitB: string;
const today = todayIn("America/New_York");
const unitStatus = async (id: string) => (await db.unit.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  ({ ctx: staffNone } = await signIn(w.staffNone.id));
  unitA = w.unitA.id;
  unitB = (await createUnit(owner, w.propB.id, { name: "B2", status: "available" })).id;
  const t = await createTenant(owner, { firstName: "Mo", lastName: "Fixit", phone: "215-555-0110" });
  await createLease(owner, { unitId: unitA, tenantIds: [t.id], startDate: today, endDate: "2099-12-31", rent: "1200" });
});

describe("tickets", () => {
  let ticketId: string;

  it("creates a numbered ticket linked to the unit's lease and blocks the unit", async () => {
    const r = await createTicket(managerA, { propertyId: w.propA.id, unitId: unitA, title: "Leaking faucet", priority: "high", blocksUnit: true });
    ticketId = r.id;
    expect(r.reference).toMatch(/^MNT-\d{4}-0001$/);
    const t = await getTicket(owner, r.id);
    expect(t).toMatchObject({ status: "reported", priority: "high", blocksUnit: true, reportedBy: "Mia Manager" });
    expect(t.lease?.id).toBeTruthy();
    expect(await unitStatus(unitA)).toBe("maintenance");
  });

  it("follows Reported → In progress → Resolved, and nothing else", async () => {
    await expect(changeTicketStatus(owner, ticketId, { status: "resolved" })).rejects.toThrow(/can't be marked resolved/);
    await changeTicketStatus(owner, ticketId, { status: "in_progress" });
    expect((await getTicket(owner, ticketId)).startedAt).toBeTruthy();
    await expect(changeTicketStatus(owner, ticketId, { status: "reported" })).rejects.toThrow();
  });

  it("the unit stays blocked while another blocking ticket is open, then returns to Occupied", async () => {
    const second = await createTicket(owner, { propertyId: w.propA.id, unitId: unitA, title: "Broken window", blocksUnit: true });
    const r1 = await changeTicketStatus(owner, ticketId, { status: "resolved", resolutionNotes: "Replaced cartridge", cost: "85.50" });
    expect(r1.unitReleased).toBeNull();
    expect(await unitStatus(unitA)).toBe("maintenance");
    const t = await getTicket(owner, ticketId);
    expect(t).toMatchObject({ status: "resolved", costCents: 8550, resolutionNotes: "Replaced cartridge" });
    const r2 = await changeTicketStatus(owner, second.id, { status: "cancelled" });
    expect(r2.unitReleased).toMatchObject({ status: "occupied" });
    expect(await unitStatus(unitA)).toBe("occupied");
    await expect(changeTicketStatus(owner, ticketId, { status: "in_progress" })).rejects.toThrow();
  });

  it("closing can keep the unit blocked; deleting an open blocking ticket frees a vacant unit", async () => {
    const u = await createUnit(owner, w.propA.id, { name: "A9", status: "available" });
    const a = await createTicket(owner, { propertyId: w.propA.id, unitId: u.id, title: "Repaint", blocksUnit: true });
    await changeTicketStatus(owner, a.id, { status: "cancelled", keepUnitBlocked: true });
    expect(await unitStatus(u.id)).toBe("maintenance");
    const b = await createTicket(owner, { propertyId: w.propA.id, unitId: u.id, title: "Floors", blocksUnit: true });
    await deleteTicket(owner, b.id);
    expect(await unitStatus(u.id)).toBe("available");
    await expect(getTicket(owner, b.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("validates input: unit must belong to the property; blocking needs a unit; common areas are fine", async () => {
    await expect(createTicket(owner, { propertyId: w.propA.id, unitId: unitB, title: "x" })).rejects.toThrow(/unit of this property/);
    await expect(createTicket(owner, { propertyId: w.propA.id, title: "x", blocksUnit: true })).rejects.toThrow(/unit to block/);
    await expect(createTicket(owner, { propertyId: w.propA.id, title: "" })).rejects.toThrow();
    const c = await createTicket(owner, { propertyId: w.propA.id, title: "Hallway light out", priority: "low" });
    expect((await getTicket(owner, c.id)).unit).toBeNull();
    await updateTicket(owner, c.id, { title: "Hallway light out (2nd floor)", priority: "medium", cost: "" });
    expect((await getTicket(owner, c.id)).title).toBe("Hallway light out (2nd floor)");
  });

  it("assignment: self needs Update; others must work on the property", async () => {
    const t = await createTicket(owner, { propertyId: w.propA.id, title: "Smoke detector" });
    const choices = await assignableStaff(owner, w.propA.id);
    expect(choices.map((c) => c.name)).toContain("Mia Manager");
    expect((await assignableStaff(owner, w.propB.id)).map((c) => c.name)).not.toContain("Mia Manager");
    await assignTicket(managerA, t.id, { assigneeId: managerA.userId });
    expect((await getTicket(owner, t.id)).assignee?.name).toBe("Mia Manager");
    await expect(assignTicket(owner, t.id, { assigneeId: w.staffNone.id })).rejects.toThrow(/works on this property/);
    const mine = await ticketTable(managerA, { assigned: "me" });
    expect(mine.data.map((r) => r.id)).toEqual([t.id]);
  });

  it("lists with stats; urgent sorts first by priority", async () => {
    await createTicket(owner, { propertyId: w.propA.id, title: "No heat", priority: "urgent" });
    const list = await ticketTable(owner, { sort: "priority", status: "reported,in_progress" });
    expect(list.data[0].priority).toBe("urgent");
    expect(list.stats.urgent).toBeGreaterThanOrEqual(1);
    expect(list.stats.resolvedThisMonth).toBe(1);
  });
});

describe("maintenance isolation and permissions", () => {
  it("manager A can't see or change Property B tickets", async () => {
    const b = await createTicket(owner, { propertyId: w.propB.id, unitId: unitB, title: "Roof leak", blocksUnit: true });
    expect((await ticketTable(managerA, {})).data.every((t) => t.property.id === w.propA.id)).toBe(true);
    await expect(getTicket(managerA, b.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(changeTicketStatus(managerA, b.id, { status: "in_progress" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(assignTicket(managerA, b.id, { assigneeId: managerA.userId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteTicket(managerA, b.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createTicket(managerA, { propertyId: w.propB.id, title: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await unitStatus(unitB)).toBe("maintenance");
  });

  it("staff without property access see nothing and can't create", async () => {
    expect((await ticketTable(staffNone, {})).data).toHaveLength(0);
    await expect(createTicket(staffNone, { propertyId: w.propA.id, title: "x" })).rejects.toThrow();
  });
});

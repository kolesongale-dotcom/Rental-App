/**
 * Phase 2 slice 1: leases + invoices. Rules from OpenKOS (one active lease per
 * unit, co-tenants, capacity, move-out voids future invoices, renewals) plus
 * the money guarantees from the brief (append-only rows, idempotent rent
 * generation, totals that always reconcile) and property isolation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { addDays, addMonths, endOfMonth, fromDb, startOfMonth, todayIn, toDb } from "@/lib/dates";
import { createTenant, tenantTable, getTenant } from "@/server/lt/tenants";
import { createLease, getLease, leaseTable, moveOutLease, renewLease, settleDeposit, updateLease } from "@/server/lt/leases";
import { endText, termText } from "@/components/lt/lease-format";
import { adjustInvoice, createManualInvoice, getInvoice, invoiceTable, voidInvoice } from "@/server/lt/invoices";
import { expireLeases, generateAllInvoices, generationHorizon } from "@/server/lt/invoice-engine";
import { createUnit, getUnitWorkspace, leasableUnits, propertyTable, setUnitRate, unitTable, updateUnit } from "@/server/portfolio";
import { createListing, listingFormDeps, setListingStatus } from "@/server/st/listings";
import { runJob } from "@/server/jobs";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
const today = todayIn("America/New_York");

const tenant = (ctx: StaffContext, first: string, last = "Tester") => createTenant(ctx, { firstName: first, lastName: last, phone: "215-555-0100" });

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  await db.unit.update({ where: { id: w.unitA.id }, data: { capacity: 2 } });
});

describe("lease creation and invoice generation", () => {
  let leaseId: string;

  it("creates a lease, marks the unit occupied and bills through the horizon", async () => {
    const t = await tenant(owner, "Ada");
    const start = addMonths(startOfMonth(today), -1);
    const r = await createLease(owner, { unitId: w.unitA.id, tenantIds: [t.id], startDate: start, endDate: "2099-12-31", rent: "1,500", deposit: "1500", dueDay: 1 });
    leaseId = r.leaseId;
    expect(r.joined).toBe(false);
    const unit = await db.unit.findUniqueOrThrow({ where: { id: w.unitA.id } });
    expect(unit.status).toBe("occupied");
    const invoices = await db.invoice.findMany({ where: { leaseId }, orderBy: { periodStart: "asc" } });
    // last month, this month, +1, +2 (horizon = end of month two months ahead)
    expect(invoices.length).toBe(4);
    expect(fromDb(invoices.at(-1)!.periodStart)! <= generationHorizon(today)).toBe(true);
    expect(invoices.every((i) => i.totalCents === 150000 && i.status === "pending")).toBe(true);
    expect(invoices[0].number).toMatch(/^INV-\d{4}-\d{4}$/);
    const lease = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
    expect(lease.reference).toMatch(/^LSE-\d{4}-0001$/);
  });

  it("running the generator twice (job + direct) creates no duplicates", async () => {
    const before = await db.invoice.count({ where: { leaseId } });
    const a = await generateAllInvoices();
    const job = await runJob("invoices");
    expect(a.created).toBe(0);
    expect(job.skipped).toBe(false);
    expect(await db.invoice.count({ where: { leaseId } })).toBe(before);
  });

  it("a second tenant joins the active lease as co-tenant; capacity is enforced", async () => {
    const b = await tenant(owner, "Ben");
    const r = await createLease(owner, { unitId: w.unitA.id, tenantIds: [b.id], startDate: today });
    expect(r).toMatchObject({ leaseId, joined: true });
    const c = await tenant(owner, "Cy");
    await expect(createLease(owner, { unitId: w.unitA.id, tenantIds: [c.id], startDate: today })).rejects.toThrow(/capacity/i);
  });

  it("a tenant cannot be on two active leases", async () => {
    const unit2 = await createUnit(owner, w.propA.id, { name: "A2", status: "available" });
    const ada = (await db.tenant.findFirstOrThrow({ where: { firstName: "Ada" } })).id;
    await expect(createLease(owner, { unitId: unit2.id, tenantIds: [ada], startDate: today, endDate: "2099-12-31", rent: "900" })).rejects.toThrow(/already has an active lease/);
  });

  it("lists leases with stats and rent status", async () => {
    const t = await leaseTable(owner, {});
    expect(t.stats.activeLeases).toBe(1);
    expect(t.data[0].tenants.map((x) => x.name)).toEqual(["Ada Tester", "Ben Tester"]);
    expect(t.data[0].rentStatus).toBe("overdue"); // last month's rent is unpaid
    expect(t.stats.overdueCents).toBeGreaterThanOrEqual(150000);
    const props = await propertyTable(owner, {});
    expect(props.data.find((p) => p.id === w.propA.id)).toMatchObject({ occupied: 1, tenants: 2 });
    const units = await unitTable(owner, w.propA.id, {});
    expect(units.data.find((u) => u.id === w.unitA.id)?.activeLease?.tenants.length).toBe(2);
  });

  it("invoice list derives Overdue and Upcoming from dates", async () => {
    const all = await invoiceTable(owner, {}, { leaseId });
    expect(all.data.map((i) => i.displayStatus)).toContain("overdue");
    expect(all.data.map((i) => i.displayStatus)).toContain("upcoming");
    const overdue = await invoiceTable(owner, { status: "overdue" });
    expect(overdue.total).toBeGreaterThanOrEqual(1);
    expect(overdue.data.every((i) => i.displayStatus === "overdue")).toBe(true);
  });
});

describe("append-only money rows (database guards)", () => {
  let invoiceId: string;
  beforeAll(async () => {
    invoiceId = (await db.invoice.findFirstOrThrow({ where: { status: "pending" }, orderBy: { periodStart: "desc" } })).id;
  });

  it("invoice lines cannot be edited or deleted", async () => {
    const line = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId } });
    await expect(db.invoiceLine.update({ where: { id: line.id }, data: { amountCents: 1 } })).rejects.toThrow();
    await expect(db.invoiceLine.delete({ where: { id: line.id } })).rejects.toThrow();
  });

  it("invoices cannot be deleted, nor their total drift from lines + adjustments", async () => {
    await expect(db.invoice.delete({ where: { id: invoiceId } })).rejects.toThrow();
    await expect(db.invoice.update({ where: { id: invoiceId }, data: { totalCents: 1 } })).rejects.toThrow();
  });

  it("adjustments add charges and credits, and the total reconciles", async () => {
    await adjustInvoice(owner, invoiceId, { type: "charge", amount: "75", reason: "Late fee" });
    await adjustInvoice(owner, invoiceId, { type: "credit", amount: "25.50", reason: "Goodwill" });
    const inv = await getInvoice(owner, invoiceId);
    expect(inv.totalCents).toBe(150000 + 7500 - 2550);
    expect(inv.adjustments.map((a) => a.amountCents)).toEqual([7500, -2550]);
    expect(inv.adjustments[0].createdBy).toBe("Olive Owner");
    await expect(adjustInvoice(owner, invoiceId, { type: "credit", amount: "999999", reason: "x" })).rejects.toThrow();
  });

  it("void is final and blocks further adjustments", async () => {
    await voidInvoice(owner, invoiceId, { reason: "Billed in error" });
    await expect(db.invoice.update({ where: { id: invoiceId }, data: { status: "pending" } })).rejects.toThrow();
    await expect(adjustInvoice(owner, invoiceId, { type: "charge", amount: "1", reason: "x" })).rejects.toThrow(/void/);
    await expect(voidInvoice(owner, invoiceId, { reason: "again" })).rejects.toThrow(/already void/);
  });

  it("a voided rent period is never regenerated", async () => {
    const before = await db.invoice.count();
    await generateAllInvoices();
    expect(await db.invoice.count()).toBe(before);
  });

  it("manual one-off invoice", async () => {
    const lease = await db.lease.findFirstOrThrow({ where: { status: "active" } });
    const inv = await createManualInvoice(owner, {
      leaseId: lease.id,
      dueDate: addDays(today, 10),
      lines: [
        { kind: "fee", description: "Key replacement", amount: "40" },
        { kind: "other", description: "Water bill", amount: "62.18" },
      ],
    });
    expect(inv.totalCents).toBe(10218);
    expect(inv.kind).toBe("manual");
  });
});

describe("property isolation for long-term data", () => {
  let leaseB: string;
  let tenantB: string;
  let invoiceB: string;

  beforeAll(async () => {
    const unitB2 = await createUnit(owner, w.propB.id, { name: "B2", status: "available" });
    const t = await tenant(owner, "Bea", "Bravo");
    tenantB = t.id;
    leaseB = (await createLease(owner, { unitId: unitB2.id, tenantIds: [t.id], startDate: today, endDate: "2099-12-31", rent: "1200" })).leaseId;
    invoiceB = (await db.invoice.findFirstOrThrow({ where: { leaseId: leaseB } })).id;
  });

  it("manager A cannot see Property B's lease, tenant or invoices", async () => {
    await expect(getLease(managerA, leaseB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getTenant(managerA, tenantB)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getInvoice(managerA, invoiceB)).rejects.toBeInstanceOf(NotFoundError);
    expect((await leaseTable(managerA, {})).data.map((l) => l.id)).not.toContain(leaseB);
    expect((await tenantTable(managerA, {})).data.map((t) => t.id)).not.toContain(tenantB);
    expect((await invoiceTable(managerA, {})).data.every((i) => i.property.id === w.propA.id)).toBe(true);
    expect((await invoiceTable(managerA, { properties: w.propB.id })).data.every((i) => i.property.id === w.propA.id)).toBe(true);
  });

  it("manager A cannot change Property B's data", async () => {
    await expect(adjustInvoice(managerA, invoiceB, { type: "credit", amount: "1", reason: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(voidInvoice(managerA, invoiceB, { reason: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(moveOutLease(managerA, leaseB, { moveOutDate: today })).rejects.toBeInstanceOf(NotFoundError);
    await expect(renewLease(managerA, leaseB, { rent: "1", extensionValue: 1, extensionUnit: "years" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createManualInvoice(managerA, { leaseId: leaseB, dueDate: today, lines: [{ kind: "fee", description: "x", amount: "1" }] })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const free = await createTenant(managerA, { firstName: "Free", lastName: "Agent" });
    const unitB2 = (await db.lease.findUniqueOrThrow({ where: { id: leaseB } })).unitId;
    await expect(createLease(managerA, { unitId: unitB2, tenantIds: [free.id], startDate: today })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("renew, move out, deposit", () => {
  let leaseId: string;
  let unitId: string;

  beforeAll(async () => {
    const u = await createUnit(owner, w.propA.id, { name: "A3", status: "available" });
    unitId = u.id;
    const t = await tenant(owner, "Dee");
    const start = addMonths(startOfMonth(today), -11);
    leaseId = (
      await createLease(owner, {
        unitId,
        tenantIds: [t.id],
        startDate: start,
        endDate: addDays(addMonths(start, 12), -1),
        rent: "1000",
        deposit: "1000",
      })
    ).leaseId;
  });

  it("renewal needs confirmation when rent is overdue, then continues the day after", async () => {
    await expect(renewLease(owner, leaseId, { rent: "1050", extensionValue: 1, extensionUnit: "years" })).rejects.toThrow(/overdue/);
    const r = await renewLease(owner, leaseId, { rent: "1050", extensionValue: 1, extensionUnit: "years", confirmedOutstanding: true });
    const old = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
    const next = await db.lease.findUniqueOrThrow({ where: { id: r.leaseId } });
    expect(old.status).toBe("renewed");
    expect(fromDb(next.startDate)).toBe(addDays(fromDb(old.endDate)!, 1));
    expect(next.depositCents).toBe(100000);
    expect(next.previousLeaseId).toBe(leaseId);
    leaseId = r.leaseId;
  });

  it("move-out ends the lease, voids unpaid future invoices and frees the unit", async () => {
    // The renewed term starts next month; the tenant leaves on its first day.
    const moveOut = fromDb((await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).startDate)!;
    const r = await moveOutLease(owner, leaseId, { moveOutDate: moveOut, reason: "voluntary_move" });
    const lease = await db.lease.findUniqueOrThrow({ where: { id: leaseId } });
    expect(lease.status).toBe("terminated");
    expect(r.voided).toBeGreaterThanOrEqual(1);
    const future = await db.invoice.findMany({ where: { leaseId, periodStart: { gt: toDb(moveOut) } } });
    expect(future.every((i) => i.status === "void")).toBe(true);
    expect((await db.unit.findUniqueOrThrow({ where: { id: unitId } })).status).toBe("available");
    await expect(moveOutLease(owner, leaseId, { moveOutDate: moveOut })).rejects.toThrow(/already ended/);
  });

  it("deposit settlement: deductions itemized, capped at the deposit, final once settled", async () => {
    await expect(
      settleDeposit(owner, leaseId, { settledOn: today, deductions: [{ reason: "Damage", amount: "2000" }] }),
    ).rejects.toThrow(/more than the deposit/);
    await settleDeposit(owner, leaseId, { settledOn: today, deductions: [{ reason: "Carpet cleaning", amount: "150" }], finalize: true });
    const l = await getLease(owner, leaseId);
    expect(l.depositSettlement).toMatchObject({ status: "settled", heldCents: 100000, refundCents: 85000, deductionsCents: 15000 });
    await expect(settleDeposit(owner, leaseId, { settledOn: today })).rejects.toThrow(/already settled/);
  });

  it("expire job marks fixed-term leases past their end date", async () => {
    const t = await tenant(owner, "Eve");
    const u = await createUnit(owner, w.propA.id, { name: "A4", status: "available" });
    const start = addMonths(today, -3);
    const { leaseId: id } = await createLease(owner, { unitId: u.id, tenantIds: [t.id], startDate: start, endDate: addDays(today, -1), rent: "800" });
    expect(await expireLeases()).toBeGreaterThanOrEqual(1);
    expect((await db.lease.findUniqueOrThrow({ where: { id } })).status).toBe("expired");
  });
});

describe("unit kinds: short-term units from the UI", () => {
  const base = { status: "available" as const };
  const listingFor = (unitId: string) => ({
    unitId,
    title: "Kind Test Suite",
    description: "A quiet suite with a garden view, a full kitchen and a fast connection for remote work.",
    bookingMode: "instant" as const,
    baseNightly: "150",
    securityDeposit: "",
    minStay: 1,
    maxStay: "",
    advanceNoticeHours: 0,
    bookingWindowDays: 365,
    checkInTime: "16:00",
    checkOutTime: "10:00",
    houseRules: "",
    amenities: "",
    paymentLinkUrl: "",
    paymentDueHours: 48,
  });

  it("createUnit makes a short-term unit when asked, and long-term by default", async () => {
    const st = await createUnit(owner, w.propA.id, { ...base, name: "Kind ST", kind: "short_term" });
    const lt = await createUnit(owner, w.propA.id, { ...base, name: "Kind LT" });
    expect(st.kind).toBe("short_term");
    expect(lt.kind).toBe("long_term");
  });

  it("a short-term unit is offered for a listing and can take one", async () => {
    const u = await createUnit(owner, w.propA.id, { ...base, name: "Kind Listing", kind: "short_term", capacity: "4" });
    expect((await listingFormDeps(owner)).units.find((x) => x.id === u.id)).toMatchObject({ taken: false });
    await createListing(owner, listingFor(u.id));
    expect((await listingFormDeps(owner)).units.find((x) => x.id === u.id)).toMatchObject({ taken: true });
  });

  it("the property's unit list shows both kinds, and a short-term unit's page opens", async () => {
    const st = await createUnit(owner, w.propA.id, { ...base, name: "Kind Both ST", kind: "short_term" });
    const rows = (await unitTable(owner, w.propA.id, { search: "Kind Both", per_page: "50" })).data;
    await createUnit(owner, w.propA.id, { ...base, name: "Kind Both LT" });
    const both = (await unitTable(owner, w.propA.id, { search: "Kind Both", per_page: "50" })).data;
    expect(rows.map((r) => r.kind)).toEqual(["short_term"]);
    expect(both.map((r) => r.kind).sort()).toEqual(["long_term", "short_term"]);
    const ws = await getUnitWorkspace(owner, w.propA.id, st.id);
    expect(ws.unit).toMatchObject({ id: st.id, kind: "short_term", canChangeKind: true });
  });

  it("refuses short-term for a unit with a lease or a rate", async () => {
    const u = await createUnit(owner, w.propA.id, { ...base, name: "Kind Leased" });
    const t = await createTenant(owner, { firstName: "Kim", lastName: "Kind", phone: "215-555-0171" });
    await createLease(owner, { unitId: u.id, tenantIds: [t.id], startDate: startOfMonth(today), endDate: "2099-12-31", rent: "900" });
    await expect(updateUnit(owner, w.propA.id, u.id, { ...base, status: "occupied", name: "Kind Leased", kind: "short_term" })).rejects.toThrow(
      "This unit has long-term records. Archive them before making it short-term.",
    );
    expect((await getUnitWorkspace(owner, w.propA.id, u.id)).unit.kindChoices).toEqual(["long_term", "both"]); // it can still become Both (D-081)
    const r = await createUnit(owner, w.propA.id, { ...base, name: "Kind Rated" });
    await setUnitRate(owner, w.propA.id, r.id, { amount: "1000", interval: "month", intervalCount: "1", effectiveFrom: today });
    await expect(updateUnit(owner, w.propA.id, r.id, { ...base, name: "Kind Rated", kind: "short_term" })).rejects.toThrow(/long-term records/);
  });

  it("refuses long-term for a unit with a live listing, and allows it once the listing is archived", async () => {
    const u = await createUnit(owner, w.propA.id, { ...base, name: "Kind Listed", kind: "short_term" });
    const l = await createListing(owner, listingFor(u.id));
    await expect(updateUnit(owner, w.propA.id, u.id, { ...base, name: "Kind Listed", kind: "long_term" })).rejects.toThrow(
      "This unit has short-term records. Archive its listing before making it long-term.",
    );
    // Leaving kind out of an edit keeps the unit's kind instead of applying the long-term default.
    await updateUnit(owner, w.propA.id, u.id, { ...base, name: "Kind Listed 2" });
    expect((await db.unit.findUniqueOrThrow({ where: { id: u.id } })).kind).toBe("short_term");
    await setListingStatus(owner, l.id, { op: "archive" });
    await updateUnit(owner, w.propA.id, u.id, { ...base, name: "Kind Listed 2", kind: "long_term" });
    expect((await db.unit.findUniqueOrThrow({ where: { id: u.id } })).kind).toBe("long_term");
  });

  it("a unit without records can switch either way; rates can't be set on short-term units", async () => {
    const u = await createUnit(owner, w.propA.id, { ...base, name: "Kind Free" });
    await updateUnit(owner, w.propA.id, u.id, { ...base, name: "Kind Free", kind: "short_term" });
    expect((await db.unit.findUniqueOrThrow({ where: { id: u.id } })).kind).toBe("short_term");
    await expect(setUnitRate(owner, w.propA.id, u.id, { amount: "1000", interval: "month", intervalCount: "1", effectiveFrom: today })).rejects.toThrow(/priced on their listing/);
  });

  it("the new-lease picker still offers long-term units only", async () => {
    const st = await createUnit(owner, w.propA.id, { ...base, name: "Kind Picker ST", kind: "short_term" });
    const lt = await createUnit(owner, w.propA.id, { ...base, name: "Kind Picker LT" });
    const ids = (await leasableUnits(owner)).map((u) => u.id);
    expect(ids).toContain(lt.id);
    expect(ids).not.toContain(st.id);
  });
});

describe("lease end dates and month-to-month rollover (D-080)", () => {
  let n = 0;
  /** A fresh unit and tenant, so each lease here stands alone. */
  async function place(name: string) {
    n++;
    const u = await createUnit(owner, w.propA.id, { name: `Roll ${n}`, status: "available" });
    const t = await tenant(owner, name, `Roll${n}`);
    return { unitId: u.id, tenantIds: [t.id] };
  }
  const rentInvoices = (leaseId: string) =>
    db.invoice.findMany({ where: { leaseId, kind: "rent", status: { not: "void" } }, orderBy: { periodStart: "asc" }, select: { periodStart: true, periodEnd: true, totalCents: true } });
  const thisMonth = startOfMonth(today);
  const lastMonth = addMonths(thisMonth, -1);

  it("a new lease needs an end date", async () => {
    await expect(createLease(owner, { ...(await place("Nora")), startDate: today, rent: "900" })).rejects.toThrow("Enter the lease end date.");
  });

  it("a rolling lease whose end date passed last month keeps billing full periods at full rent", async () => {
    const start = addMonths(thisMonth, -3);
    const end = addDays(lastMonth, 14); // the 15th of last month
    const { leaseId } = await createLease(owner, { ...(await place("Rory")), startDate: start, endDate: end, continuesMonthToMonth: true, rent: "1000", prorate: true, dueDay: 1 });
    await expireLeases();
    await generateAllInvoices();
    expect((await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).status).toBe("active");
    const rows = await rentInvoices(leaseId);
    const now = rows.find((i) => fromDb(i.periodStart) === thisMonth);
    expect(now).toMatchObject({ totalCents: 100_000 });
    expect(fromDb(now!.periodEnd)).toBe(endOfMonth(thisMonth));
    // The month the term ended isn't cut short either.
    expect(rows.find((i) => fromDb(i.periodStart) === lastMonth)).toMatchObject({ totalCents: 100_000 });
    expect(new Set(rows.map((i) => fromDb(i.periodStart))).size).toBe(rows.length);
  });

  it("a lease that doesn't roll over expires after its end date and stops billing", async () => {
    const { leaseId } = await createLease(owner, { ...(await place("Finn")), startDate: addMonths(thisMonth, -3), endDate: addDays(thisMonth, -1), continuesMonthToMonth: false, rent: "1000" });
    await expireLeases();
    await generateAllInvoices();
    expect((await db.lease.findUniqueOrThrow({ where: { id: leaseId } })).status).toBe("expired");
    const rows = await rentInvoices(leaseId);
    expect(rows.every((i) => fromDb(i.periodStart)! < thisMonth)).toBe(true);
  });

  it("shows the three kinds of end", () => {
    expect(termText({ startDate: "2025-06-01", endDate: "2026-05-31" })).toBe("06/01/2025 – 05/31/2026");
    expect(termText({ startDate: "2025-06-01", endDate: "2026-05-31", continuesMonthToMonth: true })).toBe("06/01/2025 – 05/31/2026, then month-to-month");
    expect(endText({ endDate: null, continuesMonthToMonth: false })).toBe("Month-to-month");
  });

  it("an older lease without an end date still reads month-to-month, and editing it needs one", async () => {
    const { leaseId } = await createLease(owner, { ...(await place("Lena")), startDate: thisMonth, endDate: addMonths(thisMonth, 12), rent: "900" });
    await db.lease.update({ where: { id: leaseId }, data: { endDate: null } }); // as saved before D-080
    const l = await getLease(owner, leaseId);
    expect(endText(l)).toBe("Month-to-month");
    await expect(updateLease(owner, leaseId, { endDate: "", notes: "x" })).rejects.toThrow("Enter the lease end date.");
    const end = addDays(addMonths(thisMonth, 12), -1);
    await updateLease(owner, leaseId, { endDate: end, continuesMonthToMonth: true });
    expect(await getLease(owner, leaseId)).toMatchObject({ endDate: end, continuesMonthToMonth: true });
  });

  it("a rolling lease can be renewed without billing a period twice; an older one without an end date can't", async () => {
    const end = addDays(lastMonth, -1); // ended two months ago; held over since
    const { leaseId } = await createLease(owner, { ...(await place("Remy")), startDate: addMonths(thisMonth, -6), endDate: end, continuesMonthToMonth: true, rent: "1000" });
    const holdover = (await rentInvoices(leaseId)).filter((i) => fromDb(i.periodStart)! > end);
    expect(holdover.length).toBeGreaterThan(0);
    const { leaseId: next } = await renewLease(owner, leaseId, { rent: "1100", extensionValue: 12, extensionUnit: "months", confirmedOutstanding: true });
    const renewed = await db.lease.findUniqueOrThrow({ where: { id: next } });
    expect(fromDb(renewed.startDate)).toBe(addDays(end, 1));
    expect(renewed.continuesMonthToMonth).toBe(true);
    // Unpaid holdover invoices moved to the new lease at the new rent: no period is billed twice.
    const starts = [...(await rentInvoices(leaseId)), ...(await rentInvoices(next))].map((i) => fromDb(i.periodStart));
    expect(new Set(starts).size).toBe(starts.length);
    expect((await rentInvoices(next)).find((i) => fromDb(i.periodStart) === thisMonth)).toMatchObject({ totalCents: 110_000 });

    const legacy = await createLease(owner, { ...(await place("Otto")), startDate: thisMonth, endDate: addMonths(thisMonth, 12), rent: "900" });
    await db.lease.update({ where: { id: legacy.leaseId }, data: { endDate: null } });
    await expect(renewLease(owner, legacy.leaseId, { rent: "950", extensionValue: 12, extensionUnit: "months" })).rejects.toThrow(/month-to-month/);
  });

  it("expiringSoon leaves out leases that roll over", async () => {
    const stats = async () => (await leaseTable(owner, {})).stats;
    const before = await stats();
    const soon = addDays(today, 30);
    await createLease(owner, { ...(await place("Ivy")), startDate: thisMonth, endDate: soon, continuesMonthToMonth: true, rent: "900" });
    const afterRolling = await stats();
    expect(afterRolling.expiringSoon).toBe(before.expiringSoon);
    expect(afterRolling.rolling).toBe(before.rolling + 1);
    await createLease(owner, { ...(await place("Jude")), startDate: thisMonth, endDate: soon, continuesMonthToMonth: false, rent: "900" });
    expect((await stats()).expiringSoon).toBe(before.expiringSoon + 1);
  });
});

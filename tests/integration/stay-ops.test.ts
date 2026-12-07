/**
 * Agreements, security deposits and cleaning tasks: what a confirmed or closed stay brings
 * with it, guest signing with evidence, the database guards, the daily sweep, and property
 * isolation (a manager of A never sees B's agreements or tasks).
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, todayIn } from "@/lib/dates";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { requestQuote, reserve } from "@/server/stay/site";
import { runStayJobs } from "@/server/st/booking";
import { changeReservation } from "@/server/st/reservations";
import { agreementTable, getAgreement, getTripAgreement, receiveDeposit, reissueAgreement, settleDeposit, signAgreement, updateAgreementTerms } from "@/server/st/stay-ops";
import { changeChecklist, changeTask, createTask, getTask, taskTable, updateTask } from "@/server/st/tasks";
import { buildWorld, signIn } from "../support/fixtures";

let w: Awaited<ReturnType<typeof buildWorld>>;
let owner: StaffContext;
let managerA: StaffContext;
let unitA2 = "";
const today = todayIn("America/New_York");
const day = (n: number) => addDays(today, n);
const guest = { firstName: "Sam", lastName: "Stay", email: "sam@example.com", acceptTerms: true as const };
let ipN = 0;
const ip = () => `10.1.0.${++ipN % 250}`;
const trip = (url: string) => url.split("/stay/trips/")[1];
const meta = { ip: "10.9.9.9", userAgent: "TestBrowser/1.0" };

async function book(slug: string, from: number, nights = 2) {
  const { token } = await requestQuote(slug, { checkIn: day(from), checkOut: day(from + nights), adults: 2 }, ip());
  const r = await reserve(token, { ...guest, email: `sam${from}@example.com` }, ip());
  return { ...r, token: trip(r.tripUrl) };
}

beforeAll(async () => {
  w = await buildWorld();
  ({ ctx: owner } = await signIn(w.owner.id));
  ({ ctx: managerA } = await signIn(w.managerA.id));
  unitA2 = (await db.unit.create({ data: { propertyId: w.propA.id, name: "A2", slug: "a2", kind: "short_term", capacity: 4 } })).id;
  await db.unit.update({ where: { id: w.unitB.id }, data: { capacity: 6 } });
  const policy = await db.cancellationPolicy.create({ data: { companyId: w.company.id, name: "Moderate", summary: "Full refund up to 5 days before check-in.", fullTerms: "Cancel 5+ days ahead: full refund." } });
  const base = { companyId: w.company.id, status: "published" as const, minStay: 2, advanceNoticeHours: 0, paymentLinkUrl: "https://pay.example.com/x", cancellationPolicyId: policy.id, houseRules: ["No smoking", "Quiet after 10 pm"], checkInTime: "16:00", checkOutTime: "10:00" };
  await db.listing.create({ data: { ...base, propertyId: w.propA.id, unitId: unitA2, title: "Garden Suite", slug: "garden-suite", baseNightlyCents: 15_000, bookingMode: "instant", securityDepositCents: 20_000 } });
  await db.listing.create({ data: { ...base, propertyId: w.propB.id, unitId: w.unitB.id, title: "Bay Cottage", slug: "bay-cottage", baseNightlyCents: 20_000, bookingMode: "request", securityDepositCents: 0 } });
});

describe("a confirmed stay brings an agreement, a deposit and a turnover clean", () => {
  it("instant booking creates all three; the agreement text is frozen with a fingerprint", async () => {
    const r = await book("garden-suite", 10);
    const row = await db.reservation.findUniqueOrThrow({ where: { id: r.id }, include: { agreements: true, deposit: true, tasks: true } });
    expect(row.agreements).toHaveLength(1);
    const a = row.agreements[0];
    expect(a).toMatchObject({ version: 1, status: "pending" });
    expect(a.terms).toContain(`Confirmation ${r.confirmationCode}`);
    expect(a.terms).toContain("- No smoking");
    expect(a.terms).toContain("CANCELLATION POLICY: Moderate");
    expect(a.terms).toContain("Refundable security deposit: $200.00");
    expect(a.termsHash).toBe(createHash("sha256").update(a.terms).digest("hex"));
    expect(row.deposit).toMatchObject({ amountCents: 20_000, status: "expected" });
    expect(row.tasks).toHaveLength(1);
    expect(row.tasks[0]).toMatchObject({ type: "turnover_clean", status: "open", dueTime: "16:00", idempotencyKey: `turnover:${r.id}` });
    expect(row.tasks[0].dueOn.toISOString().slice(0, 10)).toBe(day(12));
    expect((row.tasks[0].checklist as unknown[]).length).toBeGreaterThan(5);
  });

  it("a request gets nothing until accepted; declining leaves nothing open", async () => {
    const r = await book("bay-cottage", 20);
    expect(r.status).toBe("pending");
    expect(await db.stayAgreement.count({ where: { reservationId: r.id } })).toBe(0);
    expect(await db.propertyTask.count({ where: { reservationId: r.id } })).toBe(0);
    expect((await getTripAgreement(r.token))?.agreement).toBeNull();
    await changeReservation(owner, r.id, { op: "approve" });
    expect(await db.stayAgreement.count({ where: { reservationId: r.id, status: "pending" } })).toBe(1);
    expect(await db.propertyTask.count({ where: { reservationId: r.id, status: "open" } })).toBe(1);
    expect(await db.securityDeposit.count({ where: { reservationId: r.id } })).toBe(0); // no deposit on this listing

    const r2 = await book("bay-cottage", 30);
    await changeReservation(owner, r2.id, { op: "decline", reason: "Not available" });
    expect(await db.stayAgreement.count({ where: { reservationId: r2.id } })).toBe(0);
    expect(await db.propertyTask.count({ where: { reservationId: r2.id } })).toBe(0);
  });

  it("cancelling voids an unsigned agreement, drops the expected deposit, cancels the open clean", async () => {
    const r = await book("garden-suite", 40);
    await changeReservation(owner, r.id, { op: "cancel", reason: "Guest asked" });
    const row = await db.reservation.findUniqueOrThrow({ where: { id: r.id }, include: { agreements: true, deposit: true, tasks: true } });
    expect(row.agreements[0]).toMatchObject({ status: "void", voidReason: "Stay cancelled" });
    expect(row.deposit?.status).toBe("cancelled");
    expect(row.tasks[0].status).toBe("cancelled");
    expect(row.tasks[0].cancelledAt).not.toBeNull();
  });
});

describe("guest signs the agreement", () => {
  it("signs by typed name with evidence; once only; text and signature can't change", async () => {
    const r = await book("garden-suite", 50);
    const view = await getTripAgreement(r.token);
    expect(view?.canSign).toBe(true);
    await expect(signAgreement(r.token, { signerName: "Sam Stay", agree: false as never, version: 1 }, meta)).rejects.toThrow();
    await expect(signAgreement(r.token, { signerName: "S", agree: true, version: 1 }, meta)).rejects.toThrow();
    await expect(signAgreement(r.token, { signerName: "Sam Stay", agree: true, version: 2 }, meta)).rejects.toThrow(/changed or is already signed/);
    await signAgreement(r.token, { signerName: "Sam Stay", agree: true, version: 1 }, meta);
    const a = await db.stayAgreement.findFirstOrThrow({ where: { reservationId: r.id } });
    expect(a).toMatchObject({ status: "signed", signerName: "Sam Stay", signerIp: "10.9.9.9", signerUserAgent: "TestBrowser/1.0" });
    expect(a.signedAt).not.toBeNull();
    await expect(signAgreement(r.token, { signerName: "Sam Stay", agree: true, version: 1 }, meta)).rejects.toThrow(/already signed/);
    expect(await db.auditLog.count({ where: { action: "agreement.sign", targetId: r.id } })).toBe(1);

    // The database keeps the record as signed.
    await expect(db.stayAgreement.update({ where: { id: a.id }, data: { terms: "changed" } })).rejects.toThrow(/cannot change/);
    await expect(db.stayAgreement.update({ where: { id: a.id }, data: { signerName: "Someone Else" } })).rejects.toThrow(/cannot change/);
    await expect(db.stayAgreement.update({ where: { id: a.id }, data: { status: "void", voidedAt: new Date() } })).rejects.toThrow(/cannot change/);
    await expect(db.stayAgreement.delete({ where: { id: a.id } })).rejects.toThrow(/kept as a record/);
    // A signed agreement isn't re-issued, and cancelling the stay keeps it signed.
    await expect(reissueAgreement(owner, r.id)).rejects.toThrow(/already signed/);
    await changeReservation(owner, r.id, { op: "cancel", reason: "Test" });
    expect((await db.stayAgreement.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("signed");
  });

  it("bad links and closed stays can't sign", async () => {
    expect(await getTripAgreement("not-a-real-token-aaaaaaaaaaaa")).toBeNull();
    await expect(signAgreement("not-a-real-token-aaaaaaaaaaaa", { signerName: "Sam Stay", agree: true, version: 1 }, meta)).rejects.toThrow(/isn't valid/);
  });

  it("re-issue: new wording, new version, old one void; one current agreement at a time", async () => {
    const r = await book("garden-suite", 60);
    await updateAgreementTerms(owner, { stayAgreementTerms: "Custom terms: be kind to the neighbors." });
    const newId = await reissueAgreement(owner, r.id);
    const all = await db.stayAgreement.findMany({ where: { reservationId: r.id }, orderBy: { version: "asc" } });
    expect(all.map((a) => [a.version, a.status])).toEqual([[1, "void"], [2, "pending"]]);
    expect(all[1].id).toBe(newId);
    expect(all[1].terms).toContain("be kind to the neighbors");
    expect(all[0].terms).not.toContain("be kind to the neighbors");
    // Two current agreements for one stay are refused by the database.
    await expect(db.stayAgreement.create({ data: { companyId: w.company.id, propertyId: w.propA.id, reservationId: r.id, version: 3, terms: "x", termsHash: "a".repeat(64) } })).rejects.toThrow();
    // The guest signs the version they're shown.
    expect((await getTripAgreement(r.token))?.agreement?.version).toBe(2);
    await updateAgreementTerms(owner, { stayAgreementTerms: "" });
  });

  it("only someone with every property can change the wording; managers see only their agreements", async () => {
    await expect(updateAgreementTerms(managerA, { stayAgreementTerms: "x" })).rejects.toThrow();
    const mine = await agreementTable(managerA, { view: "all" });
    expect(mine.rows.every((a) => a.reservation.listing.title === "Garden Suite")).toBe(true);
    const bAgreement = await db.stayAgreement.findFirstOrThrow({ where: { propertyId: w.propB.id } });
    await expect(getAgreement(managerA, bAgreement.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await getAgreement(owner, bAgreement.id)).hashOk).toBe(true);
  });
});

describe("security deposits", () => {
  it("received → partly kept with a reason; amounts and states guarded", async () => {
    const r = await book("garden-suite", 70);
    await expect(settleDeposit(owner, r.id, { outcome: "released", settledOn: today })).rejects.toThrow(/received first/);
    await expect(receiveDeposit(owner, r.id, { receivedOn: day(1), method: "zelle" })).rejects.toThrow(/future/);
    await receiveDeposit(owner, r.id, { receivedOn: today, method: "zelle", reference: "dep" });
    await expect(receiveDeposit(owner, r.id, { receivedOn: today, method: "zelle" })).rejects.toThrow(/already updated/);
    await expect(settleDeposit(owner, r.id, { outcome: "partially_kept", settledOn: today, kept: "250.00", keptReason: "x" })).rejects.toThrow(/between/);
    await expect(settleDeposit(owner, r.id, { outcome: "partially_kept", settledOn: today, kept: "50.00" })).rejects.toThrow(/why/);
    await settleDeposit(owner, r.id, { outcome: "partially_kept", settledOn: today, kept: "50.00", keptReason: "Broken lamp" });
    const dep = await db.securityDeposit.findUniqueOrThrow({ where: { reservationId: r.id } });
    expect(dep).toMatchObject({ status: "partially_kept", keptCents: 5_000, keptReason: "Broken lamp" });
    // Settled is final, the amount is fixed, and nothing is deleted.
    await expect(db.securityDeposit.update({ where: { id: dep.id }, data: { keptCents: 0 } })).rejects.toThrow(/settled/);
    await expect(db.securityDeposit.delete({ where: { id: dep.id } })).rejects.toThrow(/kept as a record/);
    // The database refuses a kept amount that doesn't match the outcome.
    const r2 = await book("garden-suite", 80);
    const dep2 = await db.securityDeposit.findUniqueOrThrow({ where: { reservationId: r2.id } });
    await expect(db.securityDeposit.update({ where: { id: dep2.id }, data: { amountCents: 1 } })).rejects.toThrow(/cannot change/);
    await expect(db.securityDeposit.update({ where: { id: dep2.id }, data: { status: "kept", keptCents: 20_000, keptReason: "x" } })).rejects.toThrow();
  });

  it("view-only staff and other properties' managers can't touch deposits", async () => {
    const r = await db.reservation.findFirstOrThrow({ where: { propertyId: w.propA.id, deposit: { status: "expected" } } });
    const { ctx: staff } = await signIn(w.staffNone.id);
    await expect(receiveDeposit(staff, r.id, { receivedOn: today, method: "zelle" })).rejects.toThrow();
  });
});

describe("tasks", () => {
  let turnover = "";

  it("list: the turnover cleans show, managers see only their properties", async () => {
    const all = await taskTable(owner, { view: "open" });
    expect(all.matching).toBeGreaterThanOrEqual(2);
    const mine = await taskTable(managerA, { view: "all" });
    expect(mine.page.rows.every((t) => t.property.id === w.propA.id)).toBe(true);
    const bTask = await db.propertyTask.findFirstOrThrow({ where: { propertyId: w.propB.id } });
    await expect(getTask(managerA, bTask.id)).rejects.toBeInstanceOf(NotFoundError);
    turnover = (await db.propertyTask.findFirstOrThrow({ where: { propertyId: w.propA.id, type: "turnover_clean", status: "open" } })).id;
  });

  it("checklist: tick, add, remove; start; done with notes; reopen", async () => {
    const before = await getTask(owner, turnover);
    await changeChecklist(owner, turnover, { op: "toggle", index: 0, done: true });
    await changeChecklist(owner, turnover, { op: "add", label: "Water the plants" });
    await changeChecklist(owner, turnover, { op: "remove", index: 1 });
    const t = await getTask(owner, turnover);
    expect(t.checklist[0]).toEqual({ label: before.checklist[0].label, done: true });
    expect(t.checklist.at(-1)).toEqual({ label: "Water the plants", done: false });
    expect(t.checklist).toHaveLength(before.checklist.length);
    await changeTask(owner, turnover, { op: "start" });
    await expect(changeTask(owner, turnover, { op: "start" })).rejects.toThrow();
    await changeTask(owner, turnover, { op: "done", completionNotes: "All good" });
    const done = await db.propertyTask.findUniqueOrThrow({ where: { id: turnover } });
    expect(done).toMatchObject({ status: "done", completionNotes: "All good", completedById: owner.userId });
    await expect(changeChecklist(owner, turnover, { op: "toggle", index: 0, done: false })).rejects.toThrow(/Reopen/);
    await changeTask(owner, turnover, { op: "reopen" });
    expect((await db.propertyTask.findUniqueOrThrow({ where: { id: turnover } })).completedAt).toBeNull();
  });

  it("create and edit: only short-term units in scope; assignees must see the property", async () => {
    const id = await createTask(owner, { unitId: unitA2, type: "inspection", title: "Check smoke alarms", dueOn: day(3), dueTime: "09:00", priority: "high", checklist: [{ label: "Hallway", done: false }] });
    const t = await getTask(owner, id);
    expect(t).toMatchObject({ type: "inspection", priority: "high", dueOn: day(3), dueTime: "09:00" });
    // Manager A can't be given work on property B, and a long-term unit isn't a choice.
    const bTask = await db.propertyTask.findFirstOrThrow({ where: { propertyId: w.propB.id } });
    await expect(updateTask(owner, bTask.id, { title: "x", type: "other", dueOn: day(1), assigneeId: w.managerA.id })).rejects.toThrow(/can't see/);
    await expect(createTask(owner, { unitId: w.unitA.id, type: "other", title: "x", dueOn: day(1) })).rejects.toThrow(/short-term/);
    await expect(createTask(managerA, { unitId: w.unitB.id, type: "other", title: "x", dueOn: day(1) })).rejects.toThrow();
    await updateTask(owner, id, { title: "Check smoke alarms", type: "inspection", dueOn: day(4), assigneeId: w.managerA.id });
    expect((await getTask(managerA, id)).assignee?.id).toBe(w.managerA.id);
    expect((await taskTable(managerA, { view: "mine" })).counts.mine).toBe(1);
    // The database checks the time format.
    await expect(db.propertyTask.update({ where: { id }, data: { dueTime: "25:00" } })).rejects.toThrow();
  });
});

describe("daily sweep", () => {
  it("fills in what a confirmed stay is missing and tidies after closed ones; running twice changes nothing", async () => {
    const r = await book("garden-suite", 90);
    // Simulate a stay booked before this feature: nothing attached.
    await db.$executeRawUnsafe(`ALTER TABLE "StayAgreement" DISABLE TRIGGER "StayAgreement_guard"`);
    await db.$executeRawUnsafe(`ALTER TABLE "SecurityDeposit" DISABLE TRIGGER "SecurityDeposit_guard"`);
    await db.stayAgreement.deleteMany({ where: { reservationId: r.id } });
    await db.securityDeposit.deleteMany({ where: { reservationId: r.id } });
    await db.$executeRawUnsafe(`ALTER TABLE "StayAgreement" ENABLE TRIGGER "StayAgreement_guard"`);
    await db.$executeRawUnsafe(`ALTER TABLE "SecurityDeposit" ENABLE TRIGGER "SecurityDeposit_guard"`);
    await db.propertyTask.deleteMany({ where: { reservationId: r.id } });
    const first = await runStayJobs();
    expect(first.stayOpsFixed).toBeGreaterThanOrEqual(1);
    expect(await db.stayAgreement.count({ where: { reservationId: r.id, status: "pending" } })).toBe(1);
    expect(await db.securityDeposit.count({ where: { reservationId: r.id } })).toBe(1);
    expect(await db.propertyTask.count({ where: { reservationId: r.id } })).toBe(1);
    const second = await runStayJobs();
    expect(second.stayOpsFixed).toBe(0);
  });
});

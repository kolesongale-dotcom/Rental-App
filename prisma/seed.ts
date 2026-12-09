/**
 * Demo seed: one company, system roles, fake staff, and PA/NJ properties with
 * 3 long-term and 3 short-term units. Idempotent: does nothing if the company
 * already exists. All names, emails and addresses are made up.
 */
import "dotenv/config";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SYSTEM_ROLES } from "../src/lib/permissions/catalog";
import { addDays, addMonths, endOfMonth, startOfMonth, todayIn, toDb, withDay, type ISODate } from "../src/lib/dates";
import { rentSchedule, type LeaseTerms } from "../src/lib/leases/schedule";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const existing = await db.company.findFirst();
  if (existing) {
    console.info("seed: company exists, skipping base data");
    await seedLongTerm(existing.id);
    await seedPayments(existing.id);
    await seedMaintenance(existing.id);
    await seedExpenses(existing.id);
    await seedStays(existing.id);
    await seedReservations(existing.id);
    return;
  }
  const password = process.env.SEED_PASSWORD || randomBytes(9).toString("base64url");
  const passwordHash = await hash(password, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });

  const company = await db.company.create({
    data: {
      name: "Rentals",
      email: "office@example.com",
      phone: "(215) 555-0142",
      address1: "100 Market St",
      city: "Doylestown",
      state: "PA",
      zip: "18901",
      timeZone: "America/New_York",
      guestSiteName: "Rentals",
    },
  });

  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const role = await db.role.create({
      data: {
        companyId: company.id,
        key: r.key,
        name: r.name,
        description: r.description,
        color: r.color,
        isSystem: true,
        permissions: { create: r.permissions.map((permission) => ({ permission })) },
      },
    });
    roles[r.key] = role.id;
  }

  const prop = (data: {
    name: string;
    slug: string;
    type: "single_family" | "duplex" | "multifamily" | "condo" | "townhouse" | "other";
    address1: string;
    city: string;
    state: string;
    zip: string;
    units: { name: string; slug: string; kind: "long_term" | "short_term"; capacity: number; bedrooms: number; bathroomsHalfUnits: number; squareFeet?: number; isWholeProperty?: boolean; status?: "available" | "occupied" }[];
  }) =>
    db.property.create({
      data: {
        companyId: company.id,
        name: data.name,
        slug: data.slug,
        type: data.type,
        address1: data.address1,
        city: data.city,
        state: data.state,
        zip: data.zip,
        units: { create: data.units },
      },
    });

  const maple = await prop({
    name: "Maple Street Duplex",
    slug: "maple-street-duplex",
    type: "duplex",
    address1: "412 Maple St",
    city: "Lancaster",
    state: "PA",
    zip: "17603",
    units: [
      { name: "Unit A", slug: "unit-a", kind: "long_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2, squareFeet: 950, status: "occupied" },
      { name: "Unit B", slug: "unit-b", kind: "long_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2, squareFeet: 950 },
    ],
  });
  await prop({
    name: "Cedar Lane House",
    slug: "cedar-lane-house",
    type: "single_family",
    address1: "88 Cedar Ln",
    city: "Doylestown",
    state: "PA",
    zip: "18901",
    units: [
      { name: "Main house", slug: "main-house", kind: "long_term", capacity: 6, bedrooms: 3, bathroomsHalfUnits: 5, squareFeet: 1800, isWholeProperty: true, status: "occupied" },
    ],
  });
  const shore = await prop({
    name: "Shore Cottages",
    slug: "shore-cottages",
    type: "multifamily",
    address1: "15 Ocean Ave",
    city: "Cape May",
    state: "NJ",
    zip: "08204",
    units: [
      { name: "Cottage 1", slug: "cottage-1", kind: "short_term", capacity: 4, bedrooms: 2, bathroomsHalfUnits: 2 },
      { name: "Cottage 2", slug: "cottage-2", kind: "short_term", capacity: 6, bedrooms: 3, bathroomsHalfUnits: 4 },
    ],
  });
  await prop({
    name: "Ridge Road Cabin",
    slug: "ridge-road-cabin",
    type: "single_family",
    address1: "7 Ridge Rd",
    city: "Lake Harmony",
    state: "PA",
    zip: "18624",
    units: [
      { name: "Cabin", slug: "cabin", kind: "short_term", capacity: 8, bedrooms: 4, bathroomsHalfUnits: 4, isWholeProperty: true },
    ],
  });

  const user = (email: string, name: string, roleKey: string, propertyIds: string[] = [], status: "active" | "invited" = "active") =>
    db.user.create({
      data: {
        email,
        name,
        status,
        passwordHash: status === "active" ? passwordHash : null,
        memberships: {
          create: {
            companyId: company.id,
            roleId: roles[roleKey],
            propertyAccess: { create: propertyIds.map((propertyId) => ({ propertyId })) },
          },
        },
      },
    });

  await user("owner@example.com", "Jane Carter", "owner");
  await user("admin@example.com", "Marcus Bell", "admin");
  await user("manager@example.com", "Priya Shah", "manager", [maple.id]);
  await user("staff@example.com", "Tom Reyes", "staff", [maple.id, shore.id]);
  await user("dana@example.com", "Dana Kim", "staff", [shore.id], "invited");

  await seedLongTerm(company.id);
  await seedPayments(company.id);
  await seedMaintenance(company.id);
  await seedExpenses(company.id);
  await seedStays(company.id);
  await seedReservations(company.id);

  console.info(
    `seed: created company, 4 properties (3 long-term + 3 short-term units) and 5 users.\n` +
      `      Sign in as owner@example.com, admin@example.com, manager@example.com or staff@example.com` +
      (process.env.SEED_PASSWORD ? " with SEED_PASSWORD." : ` with password: ${password}`),
  );
}

/** Number like INV-2026-0001 from the per-company counter (same scheme as the app). */
async function nextNumber(companyId: string, kind: "lease" | "invoice" | "receipt" | "ticket", year: number) {
  const c = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { leasePrefix: true, invoicePrefix: true, receiptPrefix: true, ticketPrefix: true } });
  const [{ value }] = await db.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("companyId", "key", "value") VALUES (${companyId}, ${kind + ":" + year}, 1)
    ON CONFLICT ("companyId", "key") DO UPDATE SET "value" = "Counter"."value" + 1 RETURNING "value"`;
  return `${{ lease: c.leasePrefix, invoice: c.invoicePrefix, receipt: c.receiptPrefix, ticket: c.ticketPrefix }[kind]}-${year}-${String(value).padStart(4, "0")}`;
}

/**
 * Long-term demo data: asking rents, tenants, two active leases and their rent
 * invoices (same schedule and horizon as the app: end of the month two months
 * ahead). Runs once: skipped when any tenant exists. Names are made up.
 */
async function seedLongTerm(companyId: string) {
  if (await db.tenant.findFirst({ where: { companyId } })) return;
  const units = await db.unit.findMany({ where: { kind: "long_term", property: { companyId } }, include: { property: true } });
  const unit = (slug: string) => units.find((u) => u.slug === slug);
  const unitA = unit("unit-a");
  const unitB = unit("unit-b");
  const house = unit("main-house");
  if (!unitA || !unitB || !house) return;
  const today = todayIn("America/New_York");
  const year = Number(today.slice(0, 4));

  const rate = (unitId: string, amountCents: number) =>
    db.unitRate.create({ data: { unitId, amountCents, interval: "month", intervalCount: 1, effectiveFrom: toDb(addMonths(startOfMonth(today), -12)) } });
  await rate(unitA.id, 145000);
  await rate(unitB.id, 145000);
  await rate(house.id, 240000);

  const tenant = (firstName: string, lastName: string, phone: string, email: string) =>
    db.tenant.create({ data: { companyId, firstName, lastName, phone, email } });
  const avery = await tenant("Avery", "Nolan", "(717) 555-0131", "avery.nolan@example.com");
  const jordan = await tenant("Jordan", "Nolan", "(717) 555-0132", "jordan.nolan@example.com");
  const sam = await tenant("Sam", "Whitfield", "(215) 555-0177", "sam.whitfield@example.com");
  await tenant("Riley", "Ortiz", "(609) 555-0190", "riley.ortiz@example.com"); // applicant, no lease yet

  const lease = async (u: NonNullable<typeof unitA>, tenantIds: string[], terms: LeaseTerms, depositCents: number) => {
    const l = await db.lease.create({
      data: {
        companyId,
        propertyId: u.propertyId,
        unitId: u.id,
        reference: await nextNumber(companyId, "lease", year),
        primaryTenantId: tenantIds[0],
        startDate: toDb(terms.startDate),
        endDate: toDb(terms.endDate),
        rentCents: terms.rentCents,
        billingInterval: terms.interval,
        billingCount: terms.count,
        billingStrategy: terms.strategy,
        dueDay: terms.dueDay,
        prorate: terms.prorate,
        depositCents,
        depositReceivedOn: toDb(terms.startDate),
        paymentLinkUrl: "https://example.com/pay/rentals",
        tenants: { create: tenantIds.map((tenantId, i) => ({ tenantId, isPrimary: i === 0 })) },
      },
    });
    await db.unit.update({ where: { id: u.id }, data: { status: "occupied" } });
    for (const p of rentSchedule(terms, endOfMonth(addMonths(today, 2)))) {
      await db.invoice.create({
        data: {
          companyId,
          propertyId: u.propertyId,
          leaseId: l.id,
          number: await nextNumber(companyId, "invoice", year),
          kind: "rent",
          periodStart: toDb(p.periodStart),
          periodEnd: toDb(p.periodEnd),
          issueDate: toDb(today),
          dueDate: toDb(p.dueDate),
          totalCents: p.amountCents,
          paymentLinkUrl: l.paymentLinkUrl,
          lines: { create: [{ kind: "rent", description: p.description, amountCents: p.amountCents }] },
        },
      });
    }
  };

  const monthStart: ISODate = startOfMonth(today);
  // Maple Street Unit A: two co-tenants, one-year lease that started this month.
  await lease(
    unitA,
    [avery.id, jordan.id],
    { startDate: monthStart, endDate: addDays(addMonths(monthStart, 12), -1), rentCents: 145000, interval: "month", count: 1, strategy: "advance", dueDay: 5, prorate: true },
    145000,
  );
  // Cedar Lane: whole house, month-to-month, moved in mid last month (prorated first invoice).
  await lease(
    house,
    [sam.id],
    { startDate: withDay(addMonths(monthStart, -1), 15), endDate: null, rentCents: 240000, interval: "month", count: 1, strategy: "advance", dueDay: 1, prorate: true },
    240000,
  );
  await db.unit.update({ where: { id: unitB.id }, data: { status: "available" } });
  console.info("seed: added long-term demo data (4 tenants, 2 leases, rent invoices).");
}

/**
 * Demo payments: the oldest open invoice of the first active lease paid in full
 * by check, and half of the next lease's oldest invoice by Zelle. Runs once
 * (skipped when the company has any payment). Same rules as the app: one
 * allocation per invoice, paidCents and status updated in the same transaction.
 */
async function seedPayments(companyId: string) {
  if (await db.payment.findFirst({ where: { companyId } })) return;
  const today = todayIn("America/New_York");
  const leases = await db.lease.findMany({
    where: { companyId, status: "active" },
    orderBy: { reference: "asc" },
    take: 2,
    include: { tenants: { where: { isPrimary: true } } },
  });
  let n = 0;
  for (const [i, l] of leases.entries()) {
    const inv = await db.invoice.findFirst({ where: { leaseId: l.id, status: "pending" }, orderBy: { dueDate: "asc" } });
    if (!inv) continue;
    const amountCents = i === 0 ? inv.totalCents : Math.round(inv.totalCents / 2);
    const due = inv.dueDate.toISOString().slice(0, 10);
    const receivedOn = due < today ? due : today;
    const number = await nextNumber(companyId, "receipt", Number(today.slice(0, 4)));
    await db.$transaction([
      db.payment.create({
        data: {
          companyId,
          propertyId: l.propertyId,
          leaseId: l.id,
          tenantId: l.tenants[0]?.tenantId ?? null,
          number,
          receivedOn: toDb(receivedOn),
          amountCents,
          method: i === 0 ? "check" : "zelle",
          checkNumber: i === 0 ? "1001" : null,
          status: "confirmed",
          confirmedAt: new Date(),
          allocations: { create: [{ invoiceId: inv.id, amountCents }] },
        },
      }),
      db.invoice.update({
        where: { id: inv.id },
        data: { paidCents: amountCents, status: amountCents >= inv.totalCents ? "paid" : "partial" },
      }),
    ]);
    n++;
  }
  if (n) console.info(`seed: added ${n} demo payment${n === 1 ? "" : "s"}.`);
}

/** Demo tickets: a leak in an occupied unit (in progress) and a common-area light (reported). Runs once. */
async function seedMaintenance(companyId: string) {
  if (await db.maintenanceTicket.findFirst({ where: { companyId } })) return;
  const year = Number(todayIn("America/New_York").slice(0, 4));
  const lease = await db.lease.findFirst({ where: { companyId, status: "active" }, orderBy: { reference: "asc" } });
  const owner = await db.membership.findFirst({ where: { companyId, role: { key: "owner" } }, select: { userId: true } });
  if (!lease) return;
  await db.maintenanceTicket.create({
    data: {
      companyId,
      propertyId: lease.propertyId,
      unitId: lease.unitId,
      leaseId: lease.id,
      reference: await nextNumber(companyId, "ticket", year),
      title: "Kitchen faucet dripping",
      description: "Tenant reports a steady drip from the kitchen faucet, worse at night.",
      priority: "medium",
      status: "in_progress",
      startedAt: new Date(),
      assigneeId: owner?.userId ?? null,
      createdById: owner?.userId ?? null,
    },
  });
  await db.maintenanceTicket.create({
    data: {
      companyId,
      propertyId: lease.propertyId,
      reference: await nextNumber(companyId, "ticket", year),
      title: "Porch light out",
      description: "Front porch light doesn't turn on. Check the bulb first, then the switch.",
      priority: "high",
      createdById: owner?.userId ?? null,
    },
  });
  console.info("seed: added 2 demo maintenance tickets.");
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });

/** Demo expenses: categories, two one-off costs and a monthly insurance bill (recorded by the expenses job). */
async function seedExpenses(companyId: string) {
  if (await db.expenseCategory.findFirst({ where: { companyId } })) return;
  const { DEFAULT_CATEGORIES } = await import("../src/lib/expenses/recurrence");
  await db.expenseCategory.createMany({ data: DEFAULT_CATEGORIES.map((c, i) => ({ companyId, name: c.name, scheduleELine: c.line, sortOrder: i })) });
  const cat = async (name: string) => (await db.expenseCategory.findFirstOrThrow({ where: { companyId, name } })).id;
  const property = await db.property.findFirst({ where: { companyId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true } });
  if (!property) return;
  const today = todayIn("America/New_York");
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000);
  await db.expense.createMany({
    data: [
      { companyId, propertyId: property.id, categoryId: await cat("Repairs"), incurredOn: day(9), amountCents: 18_500, vendor: "Ridge Plumbing", description: "Kitchen faucet cartridge" },
      { companyId, propertyId: property.id, categoryId: await cat("Supplies"), incurredOn: day(3), amountCents: 4_237, vendor: "Hardware store", description: "Smoke detector batteries" },
    ],
  });
  const first = `${today.slice(0, 7)}-01`;
  await db.recurringExpense.create({
    data: { companyId, propertyId: property.id, categoryId: await cat("Insurance"), amountCents: 9_800, vendor: "Landlord insurance", description: "Monthly premium", everyCount: 1, everyUnit: "month", startDate: new Date(`${first}T00:00:00Z`), nextDueOn: new Date(`${first}T00:00:00Z`) },
  });
}

/**
 * Demo short-term setup: a cancellation policy, a listing on each short-term unit
 * (the first by name published with a rate plan, a summer season and a cleaning fee; the
 * others drafts) and one owner hold. Taxes stay off (D-023). Runs once: skipped
 * when the company has any listing. All copy is made up.
 */
async function seedStays(companyId: string) {
  if (await db.listing.findFirst({ where: { companyId } })) return;
  const units = await db.unit.findMany({ where: { property: { companyId, deletedAt: null }, kind: "short_term", deletedAt: null }, orderBy: { name: "asc" }, include: { property: { select: { id: true, name: true } } } });
  if (!units.length) return;
  const policy = await db.cancellationPolicy.create({
    data: { companyId, name: "Moderate", type: "moderate", summary: "Full refund up to 5 days before check-in.", fullTerms: "Cancel at least 5 days before check-in for a full refund. Later cancellations are not refunded, except for the security deposit.", freeCancelHours: 120 },
  });
  const today = todayIn("America/New_York");
  const rules = ["No smoking", "No parties or events", "Quiet hours 10 p.m. to 8 a.m."];
  const copy: Record<string, { title: string; subtitle: string; description: string; nightly: number; amenities: string[] }> = {
    "Cottage 1": { title: "Bayside Cottage", subtitle: "Two bedrooms, a short walk to the beach", description: "A bright two-bedroom cottage with a screened porch, a full kitchen and outdoor shower. Beach chairs and towels are in the shed. Good for a couple or a small family.", nightly: 185_00, amenities: ["Wi-Fi", "Kitchen", "Screened porch", "Outdoor shower", "Free parking"] },
    "Cottage 2": { title: "Dune Cottage", subtitle: "Three bedrooms with a fenced yard", description: "Three bedrooms, two baths and a fenced yard with a grill. Sleeps six. Bikes are available on request.", nightly: 245_00, amenities: ["Wi-Fi", "Kitchen", "Fenced yard", "Grill", "Washer and dryer"] },
    Cabin: { title: "Ridge Road Cabin", subtitle: "Whole cabin in the woods", description: "A four-bedroom cabin on two wooded acres with a wood stove and a deck facing the ridge.", nightly: 320_00, amenities: ["Wi-Fi", "Wood stove", "Deck", "Kitchen"] },
  };
  const owner = await db.user.findFirst({ where: { memberships: { some: { companyId, role: { key: "owner" } } } }, select: { id: true } });
  for (const [i, u] of units.entries()) {
    const c = copy[u.name] ?? { title: u.name, subtitle: "", description: "", nightly: 150_00, amenities: ["Wi-Fi"] };
    const live = i === 0;
    const listing = await db.listing.create({
      data: {
        companyId, propertyId: u.propertyId, unitId: u.id, title: u.name, slug: c.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
        subtitle: c.subtitle, description: c.description, status: live ? "published" : "draft", publishedAt: live ? new Date() : null, bookingMode: "instant",
        baseNightlyCents: c.nightly, securityDepositCents: 250_00, minStay: 1, advanceNoticeHours: 0, bookingWindowDays: 730, houseRules: rules, amenities: c.amenities,
        paymentLinkUrl: live ? "https://pay.example.com/rentals" : null, cancellationPolicyId: live ? policy.id : null, isSample: true,
      },
    });
    if (!live) continue;
    const plan = await db.ratePlan.create({ data: { listingId: listing.id, name: "Standard", isDefault: true, baseNightlyCents: c.nightly, weeklyDiscountBps: 1000, monthlyDiscountBps: 2000 } });
    const year = Number(today.slice(0, 4)) + (today.slice(5) > "09-01" ? 1 : 0);
    await db.seasonalRate.create({ data: { ratePlanId: plan.id, name: "Summer", startDate: toDb(`${year}-06-15` as ISODate), endDate: toDb(`${year}-09-02` as ISODate), nightlyCents: c.nightly + 60_00, minStay: 3, priority: 10 } });
    await db.fee.create({ data: { listingId: listing.id, name: "Cleaning fee", feeType: "cleaning", calc: "fixed", amountCents: 95_00 } });
    const start = addDays(today, 10);
    await db.calendarBlock.create({ data: { companyId, propertyId: u.propertyId, unitId: u.id, listingId: listing.id, startDate: toDb(start), endDate: toDb(addDays(start, 3)), reason: "owner_block", notes: "Family visit", createdById: owner?.id ?? null } });
  }
}

/**
 * Demo stays on the published listing: a confirmed stay with a part payment and a short
 * message thread, and a request waiting for an answer. Same rules as the app: lines add up
 * to the total, each stay holds its nights, the trip link is derived from the id (D-063).
 * Runs once: skipped when the company has any reservation. Guests are made up.
 */
async function seedReservations(companyId: string) {
  if (await db.reservation.findFirst({ where: { companyId } })) return;
  const listing = await db.listing.findFirst({ where: { companyId, status: "published", deletedAt: null }, include: { fees: { where: { isActive: true, required: true } } } });
  if (!listing) return;
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is needed to seed reservations");
  const today = todayIn("America/New_York");
  const owner = await db.user.findFirst({ where: { memberships: { some: { companyId, role: { key: "owner" } } } }, select: { id: true } });
  const stays = [
    { first: "Laura", last: "Bennett", email: "laura.bennett@example.com", phone: "(267) 555-0133", start: 4, nights: 3, status: "confirmed" as const, paid: 500_00, note: "We'll arrive around 6 pm.", messages: [["from_guest", "Hi! Is there a crib we could use?"], ["from_host", "Yes, there's a travel crib in the hall closet. See you then!"]] },
    { first: "Tom", last: "Alvarez", email: "tom.alvarez@example.com", phone: null, start: 20, nights: 4, status: "pending" as const, paid: 0, note: null, messages: [] as string[][] },
  ];
  let n = 0;
  for (const g of stays) {
    const checkIn = addDays(today, g.start);
    const checkOut = addDays(checkIn, g.nights);
    const clash = await db.calendarBlock.findFirst({ where: { unitId: listing.unitId, status: "active", startDate: { lt: toDb(checkOut) }, endDate: { gt: toDb(checkIn) } } });
    if (clash) continue;
    const guest = await db.guest.upsert({ where: { companyId_email: { companyId, email: g.email } }, update: {}, create: { companyId, firstName: g.first, lastName: g.last, email: g.email, phone: g.phone } });
    const nightly = listing.baseNightlyCents;
    const fees = listing.fees.filter((f) => f.calc === "fixed");
    const total = nightly * g.nights + fees.reduce((a, f) => a + f.amountCents, 0);
    const id = randomUUID();
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const code = "R" + Array.from(randomBytes(7), (b) => alphabet[b % alphabet.length]).join("");
    const tripToken = createHmac("sha256", secret).update(`trip:${id}`).digest("base64url");
    const paid = Math.min(g.paid, total);
    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.reservation.create({
        data: {
          id, companyId, propertyId: listing.propertyId, unitId: listing.unitId, listingId: listing.id, guestId: guest.id, confirmationCode: code, source: "direct", status: g.status,
          checkIn: toDb(checkIn), checkOut: toDb(checkOut), nights: g.nights, adults: 2, children: g.status === "confirmed" ? 1 : 0, pets: 0,
          lodgingCents: nightly * g.nights, feeCents: total - nightly * g.nights, taxCents: 0, totalCents: total, depositCents: listing.securityDepositCents,
          paidCents: paid, paymentState: paid === 0 ? "unpaid" : paid >= total ? "paid" : "partial",
          paymentLinkUrl: listing.paymentLinkUrl, paymentDueAt: new Date(now.getTime() + listing.paymentDueHours * 3_600_000), cancellationPolicyId: listing.cancellationPolicyId,
          bookingSnapshot: { listing: { id: listing.id, title: listing.title, slug: listing.slug, checkInTime: listing.checkInTime, checkOutTime: listing.checkOutTime, houseRules: listing.houseRules }, seeded: true },
          tripTokenHash: createHmac("sha256", secret).update(tripToken).digest("hex"),
          guestNotes: g.note, termsAcceptedAt: now, decidedAt: g.status === "confirmed" ? now : null,
          lines: {
            create: [
              ...Array.from({ length: g.nights }, (_, i) => {
                const d = addDays(checkIn, i);
                return { kind: "night" as const, date: toDb(d), description: `Night of ${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`, amountCents: nightly, sortOrder: i };
              }),
              ...fees.map((f, i) => ({ kind: "fee" as const, description: f.name, amountCents: f.amountCents, sortOrder: 2000 + i })),
            ],
          },
          conversation: { create: { companyId, propertyId: listing.propertyId, guestId: guest.id, lastMessageAt: g.messages.length ? now : null, staffReadAt: g.messages.length ? now : null } },
        },
      });
      await tx.calendarBlock.create({ data: { companyId, propertyId: listing.propertyId, unitId: listing.unitId, listingId: listing.id, startDate: toDb(checkIn), endDate: toDb(checkOut), reason: "reservation", source: "direct", reservationId: id, notes: `Reservation ${code}` } });
      const conv = await tx.conversation.findUniqueOrThrow({ where: { reservationId: id } });
      for (const [i, [direction, body]] of g.messages.entries())
        await tx.message.create({ data: { conversationId: conv.id, direction: direction as "from_guest" | "from_host", body, senderUserId: direction === "from_host" ? (owner?.id ?? null) : null, createdAt: new Date(now.getTime() - (g.messages.length - i) * 3_600_000) } });
    });
    if (paid > 0) {
      const number = await nextNumber(companyId, "receipt", Number(today.slice(0, 4)));
      await db.stayPayment.create({ data: { companyId, propertyId: listing.propertyId, reservationId: id, number, receivedOn: toDb(today), amountCents: paid, method: "zelle", reference: "Deposit", recordedById: owner?.id ?? null } });
    }
    n++;
  }
  if (n) console.info(`seed: ${n} demo reservation(s) on ${listing.title}`);
}

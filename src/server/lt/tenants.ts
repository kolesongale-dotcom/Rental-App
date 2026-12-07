import "server-only";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/permissions/authorize";
import { NotFoundError, type StaffContext } from "@/lib/permissions/context";
import { scopedDb } from "@/lib/permissions/scoped";
import { fromDb, isISODate, toDb } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "../errors";
import { paginate, tableParams } from "../table";

/** Tenants (adapted from OpenKOS tenants, Apache-2.0). U.S. fields: first/last name, phone, email, emergency contact. */

export const tenantListParams = tableParams(["name", "phone", "email"] as const, "name");

export const fullName = (t: { firstName: string; lastName: string }) => `${t.firstName} ${t.lastName}`.trim();

const leaseSummaryInclude = {
  where: { lease: { status: "active" } },
  take: 1,
  include: {
    lease: {
      include: {
        unit: { select: { id: true, name: true, isWholeProperty: true } },
        property: { select: { id: true, name: true, city: true } },
        tenants: { include: { tenant: { select: { id: true, firstName: true, lastName: true, phone: true } } }, orderBy: { isPrimary: "desc" } },
      },
    },
  },
} satisfies Prisma.Tenant$leaseLinksArgs;

type TenantWithLease = Prisma.TenantGetPayload<{ include: { leaseLinks: typeof leaseSummaryInclude } }>;

function toTenantView(t: TenantWithLease) {
  const link = t.leaseLinks[0];
  const l = link?.lease;
  return {
    id: t.id,
    firstName: t.firstName,
    lastName: t.lastName,
    name: fullName(t),
    email: t.email,
    phone: t.phone,
    dateOfBirth: fromDb(t.dateOfBirth),
    emergencyContactName: t.emergencyContactName,
    emergencyContactPhone: t.emergencyContactPhone,
    notes: t.notes,
    isActive: t.isActive,
    archived: t.deletedAt !== null,
    status: t.deletedAt ? ("archived" as const) : t.isActive ? ("active" as const) : ("inactive" as const),
    activeLease: l
      ? {
          id: l.id,
          reference: l.reference,
          startDate: fromDb(l.startDate),
          endDate: fromDb(l.endDate),
          rentCents: l.rentCents,
          billingInterval: l.billingInterval,
          billingCount: l.billingCount,
          unit: l.unit,
          property: l.property,
          isPrimary: link.isPrimary,
          tenants: l.tenants.map((x) => ({ id: x.tenant.id, name: fullName(x.tenant), phone: x.tenant.phone, isPrimary: x.isPrimary })),
        }
      : null,
  };
}

export type TenantView = ReturnType<typeof toTenantView>;

const csv = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);

export async function tenantTable(ctx: StaffContext, raw: Record<string, string>) {
  authorize(ctx, "tenants.view");
  const p = tenantListParams.parse(raw);
  const statuses = csv(raw.status);
  const leaseFilter = csv(raw.lease);
  const statusOr: Prisma.TenantWhereInput[] = [];
  if (statuses.includes("active")) statusOr.push({ deletedAt: null, isActive: true });
  if (statuses.includes("inactive")) statusOr.push({ deletedAt: null, isActive: false });
  if (statuses.includes("archived")) statusOr.push({ deletedAt: { not: null } });
  const and: Prisma.TenantWhereInput[] = [];
  if (statusOr.length) and.push({ OR: statusOr });
  else and.push({ deletedAt: null });
  if (leaseFilter.length === 1) {
    and.push(
      leaseFilter[0] === "active"
        ? { leaseLinks: { some: { lease: { status: "active" } } } }
        : { leaseLinks: { none: { lease: { status: "active" } } } },
    );
  }
  if (p.search) {
    const words = p.search.split(/\s+/).slice(0, 3);
    and.push(
      ...words.map((w) => ({
        OR: [
          { firstName: { contains: w, mode: "insensitive" as const } },
          { lastName: { contains: w, mode: "insensitive" as const } },
          { email: { contains: w, mode: "insensitive" as const } },
          { phone: { contains: w.replace(/\D/g, "") || w } },
        ],
      })),
    );
  }
  const where: Prisma.TenantWhereInput = { AND: and };
  const dir = p.sort.desc ? "desc" : "asc";
  const orderBy: Prisma.TenantOrderByWithRelationInput[] =
    p.sort.col === "name" ? [{ lastName: dir }, { firstName: dir }] : p.sort.col === "phone" ? [{ phone: dir }] : [{ email: dir }];
  const sdb = scopedDb(ctx);
  const [total, rows] = await Promise.all([
    sdb.tenant.count({ where }),
    sdb.tenant.findMany({ where, orderBy, skip: (p.page - 1) * p.per_page, take: p.per_page, include: { leaseLinks: leaseSummaryInclude } }),
  ]);
  return { ...paginate(rows.map(toTenantView), total, p.page, p.per_page), sort: p.sort.raw, search: p.search, perPage: p.per_page };
}

export async function getTenant(ctx: StaffContext, id: string) {
  authorize(ctx, "tenants.view");
  const t = await scopedDb(ctx).tenant.findFirst({ where: { id }, include: { leaseLinks: leaseSummaryInclude } });
  if (!t) throw new NotFoundError();
  return toTenantView(t);
}

/** Tenants that can be put on a new lease: active, not archived, no active lease. */
export async function assignableTenants(ctx: StaffContext) {
  authorize(ctx, "tenants.view");
  const rows = await scopedDb(ctx).tenant.findMany({
    where: { deletedAt: null, isActive: true, leaseLinks: { none: { lease: { status: "active" } } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: { id: true, firstName: true, lastName: true, phone: true, email: true },
  });
  return rows.map((t) => ({ id: t.id, name: fullName(t), phone: t.phone, email: t.email }));
}

export type AssignableTenant = Awaited<ReturnType<typeof assignableTenants>>[number];

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

/** U.S. phone: keep digits, show as (555) 555-5555. */
export const usPhone = z
  .string()
  .trim()
  .optional()
  .transform((v, c) => {
    if (!v) return null;
    let d = v.replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
    if (d.length !== 10) {
      c.addIssue({ code: "custom", message: "Enter a 10-digit U.S. phone number." });
      return z.NEVER;
    }
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  });

export const tenantInput = z.object({
  firstName: z.string().trim().min(1, "Enter the first name.").max(80),
  lastName: z.string().trim().min(1, "Enter the last name.").max(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((v, c) => {
      if (!v) return null;
      if (!z.email().safeParse(v).success) {
        c.addIssue({ code: "custom", message: "Enter a valid email address." });
        return z.NEVER;
      }
      return v;
    }),
  phone: usPhone,
  dateOfBirth: z
    .string()
    .optional()
    .transform((v, c) => {
      if (!v) return null;
      if (!isISODate(v)) {
        c.addIssue({ code: "custom", message: "Enter a valid date." });
        return z.NEVER;
      }
      return toDb(v);
    }),
  emergencyContactName: opt(120),
  emergencyContactPhone: usPhone,
  notes: opt(4000),
  isActive: z.boolean().default(true),
});

export async function createTenant(ctx: StaffContext, input: z.input<typeof tenantInput>, ip?: string) {
  authorize(ctx, "tenants.create");
  const data = tenantInput.parse(input);
  const t = await scopedDb(ctx).tenant.create({ data: { ...data, companyId: ctx.companyId } });
  await audit({ action: "tenants.create", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: t.id, ip });
  return t;
}

export async function updateTenant(ctx: StaffContext, id: string, input: z.input<typeof tenantInput>, ip?: string) {
  authorize(ctx, "tenants.update");
  const data = tenantInput.parse(input);
  const sdb = scopedDb(ctx);
  const current = await sdb.tenant.findFirst({ where: { id, deletedAt: null }, include: { leaseLinks: { where: { lease: { status: "active" } }, select: { leaseId: true } } } });
  if (!current) throw new NotFoundError();
  if (!data.isActive && current.leaseLinks.length) {
    throw new ValidationError("This tenant has an active lease. Move them out before marking them inactive.", "isActive");
  }
  await sdb.tenant.update({ where: { id }, data });
  await audit({ action: "tenants.update", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: id, ip });
}

/** Archive (OpenKOS soft delete). Blocked while the tenant is on an active lease. */
export async function archiveTenant(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "tenants.delete");
  const sdb = scopedDb(ctx);
  const t = await sdb.tenant.findFirst({ where: { id, deletedAt: null }, include: { leaseLinks: { where: { lease: { status: "active" } }, select: { leaseId: true } } } });
  if (!t) throw new NotFoundError();
  if (t.leaseLinks.length) throw new ValidationError("This tenant has an active lease. Move them out before archiving.");
  await sdb.tenant.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit({ action: "tenants.archive", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: id, ip });
}

export async function restoreTenant(ctx: StaffContext, id: string, ip?: string) {
  authorize(ctx, "tenants.update");
  const { count } = await scopedDb(ctx).tenant.updateMany({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null } });
  if (count !== 1) throw new NotFoundError();
  await audit({ action: "tenants.restore", actorId: ctx.userId, companyId: ctx.companyId, targetType: "tenant", targetId: id, ip });
}

/** A tenant's lease history (Tenant workspace → Leases tab). */
export async function tenantLeases(ctx: StaffContext, tenantId: string) {
  await getTenant(ctx, tenantId);
  authorize(ctx, "leases.view");
  const rows = await scopedDb(ctx).lease.findMany({
    where: { tenants: { some: { tenantId } } },
    orderBy: { startDate: "desc" },
    include: { unit: { select: { name: true } }, property: { select: { name: true } } },
  });
  return rows.map((l) => ({
    id: l.id,
    reference: l.reference,
    unit: l.unit.name,
    property: l.property.name,
    startDate: fromDb(l.startDate),
    endDate: fromDb(l.endDate),
    rentCents: l.rentCents,
    billingInterval: l.billingInterval,
    billingCount: l.billingCount,
    status: l.status,
  }));
}

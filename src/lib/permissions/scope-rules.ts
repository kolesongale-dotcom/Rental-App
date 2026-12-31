/**
 * Which models are property-scoped, and how. Pure, so a unit test can check
 * that every Prisma model is classified (a new model fails the test until it
 * is added to one of the two lists).
 */
import type { StaffContext } from "./context";

type Ctx = Pick<StaffContext, "companyId" | "propertyScope">;
type Where = Record<string, unknown>;

const ids = (ctx: Ctx): string[] => (ctx.propertyScope.all ? [] : [...ctx.propertyScope.ids]);

/** Rows that carry companyId + propertyId directly (Lease, Invoice). */
const byProperty = (ctx: Ctx): Where =>
  ctx.propertyScope.all ? { companyId: ctx.companyId } : { companyId: ctx.companyId, propertyId: { in: ids(ctx) } };

const unitScope = (ctx: Ctx): Where =>
  ctx.propertyScope.all
    ? { property: { companyId: ctx.companyId } }
    : { property: { companyId: ctx.companyId }, propertyId: { in: ids(ctx) } };

/**
 * Tenants belong to the company. A user limited to some properties sees
 * tenants with a lease in one of them, plus tenants with no lease at all
 * (new people not yet placed). Tenants whose leases are all elsewhere are hidden.
 */
const tenantScope = (ctx: Ctx): Where =>
  ctx.propertyScope.all
    ? { companyId: ctx.companyId }
    : {
        companyId: ctx.companyId,
        OR: [{ leaseLinks: { some: { lease: byProperty(ctx) } } }, { leaseLinks: { none: {} } }],
      };

/** Documents carry their owner's property; a tenant-only document follows the tenant's visibility. */
const documentScope = (ctx: Ctx): Where =>
  ctx.propertyScope.all
    ? { companyId: ctx.companyId }
    : { companyId: ctx.companyId, OR: [{ propertyId: { in: ids(ctx) } }, { propertyId: null, tenant: tenantScope(ctx) }] };

/** Guests, like tenants: visible with a stay in a property the user can access, or with no stays yet. */
const guestScope = (ctx: Ctx): Where =>
  ctx.propertyScope.all
    ? { companyId: ctx.companyId }
    : { companyId: ctx.companyId, OR: [{ reservations: { some: byProperty(ctx) } }, { reservations: { none: {} } }] };

export const PROPERTY_SCOPED_MODELS = {
  Property: (ctx: Ctx): Where =>
    ctx.propertyScope.all ? { companyId: ctx.companyId } : { companyId: ctx.companyId, id: { in: ids(ctx) } },
  Unit: unitScope,
  UnitRate: (ctx: Ctx): Where => ({ unit: unitScope(ctx) }),
  Tenant: tenantScope,
  Lease: byProperty,
  LeaseTenant: (ctx: Ctx): Where => ({ lease: byProperty(ctx) }),
  Occupant: (ctx: Ctx): Where => ({ lease: byProperty(ctx) }),
  DepositSettlement: (ctx: Ctx): Where => ({ lease: byProperty(ctx) }),
  DepositDeduction: (ctx: Ctx): Where => ({ settlement: { lease: byProperty(ctx) } }),
  Invoice: byProperty,
  InvoiceLine: (ctx: Ctx): Where => ({ invoice: byProperty(ctx) }),
  InvoiceAdjustment: (ctx: Ctx): Where => ({ invoice: byProperty(ctx) }),
  Payment: byProperty,
  PaymentAllocation: (ctx: Ctx): Where => ({ payment: byProperty(ctx) }),
  ReminderLog: (ctx: Ctx): Where => ({ lease: byProperty(ctx) }),
  MaintenanceTicket: byProperty,
  Document: documentScope,
  ExpenseCategory: (ctx: Ctx): Where => ({ companyId: ctx.companyId }),
  PaymentOption: (ctx: Ctx): Where => ({ companyId: ctx.companyId }),
  AgreementTemplate: (ctx: Ctx): Where => ({ companyId: ctx.companyId }),
  Expense: byProperty,
  RecurringExpense: byProperty,
  // Short-term (Phase 3)
  Listing: byProperty,
  RatePlan: (ctx: Ctx): Where => ({ listing: byProperty(ctx) }),
  SeasonalRate: (ctx: Ctx): Where => ({ ratePlan: { listing: byProperty(ctx) } }),
  Fee: (ctx: Ctx): Where => ({ listing: byProperty(ctx) }),
  TaxRule: (ctx: Ctx): Where => ({ listing: byProperty(ctx) }),
  ListingPhoto: (ctx: Ctx): Where => ({ listing: byProperty(ctx) }),
  StayPrice: (ctx: Ctx): Where => ({ listing: byProperty(ctx) }),
  CancellationPolicy: (ctx: Ctx): Where => ({ companyId: ctx.companyId }),
  CalendarBlock: byProperty,
  Guest: guestScope,
  Quote: byProperty,
  Reservation: byProperty,
  ReservationLine: (ctx: Ctx): Where => ({ reservation: byProperty(ctx) }),
  StayPayment: byProperty,
  Conversation: byProperty,
  StayAgreement: byProperty,
  SecurityDeposit: byProperty,
  PropertyTask: byProperty,
  Message: (ctx: Ctx): Where => ({ conversation: byProperty(ctx) }),
  StoredFile: (ctx: Ctx): Where => (ctx.propertyScope.all ? { companyId: ctx.companyId } : { companyId: ctx.companyId, documents: { some: documentScope(ctx) } }),
} as const;

export type ScopedModel = keyof typeof PROPERTY_SCOPED_MODELS;

/**
 * How a top-level create is checked:
 *  - all-properties: only users with access to every property (new properties);
 *  - company: companyId is forced to the caller's company;
 *  - property: propertyId must be one the caller can access (companyId forced when the model has one);
 *  - parent: never created directly; write it nested under its scoped parent
 *    (e.g. `scopedDb.invoice.update({ where, data: { adjustments: { create } } })`).
 */
export const CREATE_RULES: Record<ScopedModel, "all-properties" | "company" | "property" | "parent"> = {
  Property: "all-properties",
  Unit: "property",
  UnitRate: "parent",
  Tenant: "company",
  Lease: "property",
  LeaseTenant: "parent",
  Occupant: "parent",
  DepositSettlement: "parent",
  DepositDeduction: "parent",
  Invoice: "property",
  InvoiceLine: "parent",
  InvoiceAdjustment: "parent",
  Payment: "property",
  PaymentAllocation: "parent",
  ReminderLog: "parent",
  MaintenanceTicket: "property",
  Document: "company",
  StoredFile: "company",
  ExpenseCategory: "company",
  PaymentOption: "company",
  AgreementTemplate: "company",
  Expense: "property",
  RecurringExpense: "property",
  Listing: "property",
  RatePlan: "parent",
  SeasonalRate: "parent",
  Fee: "parent",
  TaxRule: "parent",
  ListingPhoto: "parent",
  StayPrice: "parent",
  CancellationPolicy: "company",
  CalendarBlock: "property",
  Guest: "company",
  Quote: "property",
  Reservation: "property",
  ReservationLine: "parent",
  StayPayment: "property",
  Conversation: "property",
  StayAgreement: "property",
  SecurityDeposit: "property",
  PropertyTask: "property",
  Message: "parent",
};

/** Models with a companyId column that creates must set to the caller's company. */
export const HAS_COMPANY_ID: ReadonlySet<ScopedModel> = new Set(["Property", "Tenant", "Lease", "Invoice", "Payment", "MaintenanceTicket", "Document", "StoredFile", "ExpenseCategory", "PaymentOption", "AgreementTemplate", "Expense", "RecurringExpense", "Listing", "CancellationPolicy", "CalendarBlock", "Guest", "Quote", "Reservation", "StayPayment", "Conversation", "StayAgreement", "SecurityDeposit", "PropertyTask"]);

/** Models that hold no property data, or are only touched by auth/admin code with its own checks. */
export const GLOBAL_MODELS = [
  "Company",
  "User",
  "Session",
  "Invitation",
  "PasswordReset",
  "RateLimit",
  "Role",
  "RolePermission",
  "Membership",
  "PropertyAccess",
  "AuditLog",
  "OutboundEmail",
  "GmailConnection",
  "Counter",
  // Tenant portal sign-in: only the portal auth code touches these (src/server/portal/auth.ts).
  "TenantAccount",
  "TenantSession",
  "TenantToken",
  // D-085 booking-site guest accounts: only src/server/stay/accounts.ts and guest-session.ts touch these.
  "GuestAccount",
  "GuestSession",
  // D-084: each notice belongs to one person; src/server/inbox.ts reads them by userId, tenantId or stay only.
  "Notification",
] as const;

export function isScopedModel(model: string): model is ScopedModel {
  return Object.prototype.hasOwnProperty.call(PROPERTY_SCOPED_MODELS, model);
}

/** Merge the scope filter into a where clause without dropping unique keys. */
export function withScope(where: Where | undefined, scope: Where): Where {
  const existing = where ?? {};
  const and = existing.AND === undefined ? [] : Array.isArray(existing.AND) ? existing.AND : [existing.AND];
  return { ...existing, AND: [...and, scope] };
}

/** Extract the target propertyId from a create/update payload, if it sets one. */
export function targetPropertyId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.propertyId === "string") return d.propertyId;
  const rel = d.property as { connect?: { id?: unknown } } | undefined;
  if (rel && typeof rel === "object") {
    if (rel.connect && typeof rel.connect.id === "string") return rel.connect.id;
    return "__nested_property_write__"; // create/connectOrCreate through a child: never allowed
  }
  return undefined;
}

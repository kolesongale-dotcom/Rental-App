"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffContext } from "@/lib/auth/session";
import { UnauthenticatedError } from "@/lib/permissions/context";
import { requestMeta } from "@/lib/request";
import { toFormState } from "@/server/action-result";
import type { FormState } from "@/server/validation";
import {
  archiveProperty,
  createProperty,
  createUnit,
  deleteUnit,
  restoreProperty,
  restoreUnit,
  setUnitRate,
  updateProperty,
  updateUnit,
} from "@/server/portfolio";
import { archiveTenant, createTenant, restoreTenant, updateTenant } from "@/server/lt/tenants";
import { createLease, moveOutLease, renewLease, settleDeposit, updateLease } from "@/server/lt/leases";
import { adjustInvoice, createManualInvoice, voidInvoice } from "@/server/lt/invoices";
import { recordPayment, verifyPayment, voidPayment } from "@/server/lt/payments";
import { sendInvoiceReminder, updateReminderSettings } from "@/server/lt/reminders";
import { setLeaseLateFee, updateLateFeeSettings, waiveLateFee } from "@/server/lt/late-fees";
import { createRecurring, recordExpense, saveCategory, setRecurringState, updateExpense, updateRecurring, voidExpense } from "@/server/lt/expenses";
import { deleteDocument, updateDocument, uploadDocument } from "@/server/lt/documents";
import { assignTicket, changeTicketStatus, createTicket, deleteTicket, updateTicket } from "@/server/lt/maintenance";

/**
 * Long-term module server actions. Each one checks the session, validates
 * ids with zod, and hands the input to a service that validates it with its
 * own zod schema, checks the permission and property scope, and audits.
 */

const id = z.string().min(1).max(50);
const plain = z.record(z.string(), z.unknown());

async function session() {
  const ctx = await getStaffContext();
  if (!ctx) throw new UnauthenticatedError();
  const { ip } = await requestMeta();
  return { ctx, ip };
}

async function run(message: string, fn: (s: Awaited<ReturnType<typeof session>>) => Promise<string | void>): Promise<FormState> {
  try {
    const s = await session();
    const newId = await fn(s);
    revalidatePath("/lt", "layout");
    return { ok: true, message, values: newId ? { id: newId } : undefined };
  } catch (e) {
    return toFormState(e);
  }
}

// ── Properties ──
export async function savePropertyAction(propertyId: string | null, input: unknown) {
  return run(propertyId ? "Property updated." : "Property created.", async ({ ctx, ip }) => {
    const data = plain.parse(input) as never;
    if (propertyId) await updateProperty(ctx, id.parse(propertyId), data, ip);
    else return (await createProperty(ctx, data, ip)).id;
  });
}

export async function propertyStatusAction(propertyId: string, op: "archive" | "restore") {
  return run(op === "archive" ? "Property archived." : "Property restored.", async ({ ctx, ip }) => {
    if (op === "archive") await archiveProperty(ctx, id.parse(propertyId), ip);
    else await restoreProperty(ctx, id.parse(propertyId), ip);
  });
}

// ── Units ──
export async function saveUnitAction(propertyId: string, unitId: string | null, input: unknown) {
  return run(unitId ? "Unit updated." : "Unit created.", async ({ ctx, ip }) => {
    const data = plain.parse(input) as never;
    if (unitId) await updateUnit(ctx, id.parse(propertyId), id.parse(unitId), data, ip);
    else return (await createUnit(ctx, id.parse(propertyId), data, ip)).id;
  });
}

export async function unitStatusAction(propertyId: string, unitId: string, op: "delete" | "restore") {
  return run(op === "delete" ? "Unit archived." : "Unit restored.", async ({ ctx, ip }) => {
    if (op === "delete") await deleteUnit(ctx, id.parse(propertyId), id.parse(unitId), ip);
    else await restoreUnit(ctx, id.parse(propertyId), id.parse(unitId), ip);
  });
}

export async function setUnitRateAction(propertyId: string, unitId: string, input: unknown) {
  return run("Asking rent updated.", async ({ ctx, ip }) => {
    await setUnitRate(ctx, id.parse(propertyId), id.parse(unitId), plain.parse(input) as never, ip);
  });
}

// ── Tenants ──
export async function saveTenantAction(tenantId: string | null, input: unknown) {
  return run(tenantId ? "Tenant updated." : "Tenant created.", async ({ ctx, ip }) => {
    const data = plain.parse(input) as never;
    if (tenantId) await updateTenant(ctx, id.parse(tenantId), data, ip);
    else return (await createTenant(ctx, data, ip)).id;
  });
}

export async function tenantStatusAction(tenantId: string, op: "archive" | "restore") {
  return run(op === "archive" ? "Tenant archived." : "Tenant restored.", async ({ ctx, ip }) => {
    if (op === "archive") await archiveTenant(ctx, id.parse(tenantId), ip);
    else await restoreTenant(ctx, id.parse(tenantId), ip);
  });
}

// ── Leases ──
export async function createLeaseAction(input: unknown): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const r = await createLease(ctx, plain.parse(input) as never, ip);
    revalidatePath("/lt", "layout");
    return {
      ok: true,
      message: r.joined ? "Tenant added to the existing lease." : `Lease created. ${r.created} invoice${r.created === 1 ? "" : "s"} generated.`,
      values: { id: r.leaseId },
    };
  } catch (e) {
    return toFormState(e);
  }
}

export async function updateLeaseAction(leaseId: string, input: unknown) {
  return run("Lease updated.", async ({ ctx, ip }) => {
    await updateLease(ctx, id.parse(leaseId), plain.parse(input) as never, ip);
  });
}

export async function renewLeaseAction(leaseId: string, input: unknown) {
  return run("Lease renewed.", async ({ ctx, ip }) => (await renewLease(ctx, id.parse(leaseId), plain.parse(input) as never, ip)).leaseId);
}

export async function moveOutLeaseAction(leaseId: string, input: unknown): Promise<FormState> {
  try {
    const { ctx, ip } = await session();
    const r = await moveOutLease(ctx, id.parse(leaseId), plain.parse(input) as never, ip);
    revalidatePath("/lt", "layout");
    const voided = r.voided ? ` ${r.voided} future invoice${r.voided === 1 ? " was" : "s were"} voided.` : "";
    return {
      ok: true,
      message: (r.newLeaseId ? "Tenant moved to the new unit." : "Move-out recorded.") + voided,
      values: r.newLeaseId ? { id: r.newLeaseId } : undefined,
    };
  } catch (e) {
    return toFormState(e);
  }
}

export async function settleDepositAction(leaseId: string, input: unknown) {
  const finalize = plain.safeParse(input).data?.finalize === true;
  return run(finalize ? "Deposit settled." : "Draft saved.", async ({ ctx, ip }) => {
    await settleDeposit(ctx, id.parse(leaseId), plain.parse(input) as never, ip);
  });
}

// ── Invoices ──
export async function adjustInvoiceAction(invoiceId: string, input: unknown) {
  return run("Adjustment added.", async ({ ctx, ip }) => {
    await adjustInvoice(ctx, id.parse(invoiceId), plain.parse(input) as never, ip);
  });
}

export async function voidInvoiceAction(invoiceId: string, input: unknown) {
  return run("Invoice voided.", async ({ ctx, ip }) => {
    await voidInvoice(ctx, id.parse(invoiceId), plain.parse(input) as never, ip);
  });
}

export async function createManualInvoiceAction(input: unknown) {
  return run("Invoice created.", async ({ ctx, ip }) => (await createManualInvoice(ctx, plain.parse(input) as never, ip)).id);
}

// ── Payments ──
export async function recordPaymentAction(leaseId: string, input: unknown) {
  return run("Payment recorded.", async ({ ctx, ip }) => (await recordPayment(ctx, id.parse(leaseId), plain.parse(input) as never, ip)).id);
}

export async function verifyPaymentAction(paymentId: string, input: unknown) {
  const decision = plain.parse(input).decision;
  return run(decision === "reject" ? "Payment rejected." : "Payment confirmed.", async ({ ctx, ip }) => {
    await verifyPayment(ctx, id.parse(paymentId), plain.parse(input) as never, ip);
  });
}

export async function voidPaymentAction(paymentId: string, input: unknown) {
  return run("Payment voided. Its invoices are open again.", async ({ ctx, ip }) => {
    await voidPayment(ctx, id.parse(paymentId), plain.parse(input) as never, ip);
  });
}

// ── Reminders ──
export async function sendReminderAction(invoiceId: string): Promise<FormState> {
  let x = { to: "", failed: "" };
  const r = await run("Reminder sent.", async ({ ctx, ip }) => {
    x = await sendInvoiceReminder(ctx, id.parse(invoiceId), ip);
  });
  if (!r.ok) return r;
  const sent = x.to ? `Reminder sent to ${x.to}.` : "";
  if (x.failed) return { ...r, warn: true, message: `${sent} The email to ${x.failed} didn't go out. It can be sent again from Admin → Email.`.trim() };
  return sent ? { ...r, message: sent } : { ...r, warn: true, message: "Email isn't set up, so nothing was sent." };
}

export async function saveReminderSettingsAction(input: unknown) {
  return run("Reminder settings saved.", async ({ ctx, ip }) => {
    await updateReminderSettings(ctx, plain.parse(input) as never, ip);
  });
}

// ── Late fees (D-073) ──
export async function saveLateFeeSettingsAction(input: unknown) {
  return run("Late fee settings saved.", async ({ ctx, ip }) => {
    await updateLateFeeSettings(ctx, plain.parse(input) as never, ip);
  });
}

export async function saveLeaseLateFeeAction(leaseId: string, input: unknown) {
  return run("Late fee saved.", async ({ ctx, ip }) => {
    await setLeaseLateFee(ctx, id.parse(leaseId), plain.parse(input) as never, ip);
  });
}

export async function waiveLateFeeAction(invoiceId: string) {
  return run("Late fee waived.", async ({ ctx, ip }) => {
    await waiveLateFee(ctx, id.parse(invoiceId), ip);
  });
}

// ── Maintenance ──
export async function saveTicketAction(ticketId: string | null, input: unknown) {
  return run(ticketId ? "Ticket updated." : "Ticket created.", async ({ ctx, ip }) => {
    const data = plain.parse(input) as never;
    if (ticketId) await updateTicket(ctx, id.parse(ticketId), data, ip);
    else return (await createTicket(ctx, data, ip)).id;
  });
}

const STATUS_MESSAGE: Record<string, string> = { in_progress: "Work started.", resolved: "Ticket resolved.", cancelled: "Ticket cancelled." };

export async function ticketStatusAction(ticketId: string, input: unknown): Promise<FormState> {
  const status = String(plain.parse(input).status ?? "");
  let released: { name: string; status: string } | null = null;
  const r = await run(STATUS_MESSAGE[status] ?? "Ticket updated.", async ({ ctx, ip }) => {
    released = (await changeTicketStatus(ctx, id.parse(ticketId), plain.parse(input) as never, ip)).unitReleased;
  });
  const u = released as { name: string; status: string } | null;
  return r.ok && u ? { ...r, message: `${r.message} ${u.name} is ${u.status} again.` } : r;
}

export async function assignTicketAction(ticketId: string, input: unknown) {
  return run("Ticket assigned.", async ({ ctx, ip }) => {
    await assignTicket(ctx, id.parse(ticketId), plain.parse(input) as never, ip);
  });
}

export async function deleteTicketAction(ticketId: string) {
  return run("Ticket deleted.", async ({ ctx, ip }) => {
    await deleteTicket(ctx, id.parse(ticketId), ip);
  });
}

// ── Documents ──
export async function uploadDocumentAction(form: FormData) {
  return run("Document uploaded.", async ({ ctx, ip }) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    return (await uploadDocument(ctx, form, ip)).id;
  });
}

export async function updateDocumentAction(documentId: string, input: unknown) {
  return run("Document updated.", async ({ ctx, ip }) => {
    await updateDocument(ctx, id.parse(documentId), plain.parse(input) as never, ip);
  });
}

export async function deleteDocumentAction(documentId: string) {
  return run("Document deleted.", async ({ ctx, ip }) => {
    await deleteDocument(ctx, id.parse(documentId), ip);
  });
}

// ── Expenses ──
const formFields = (form: FormData) => Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "receipt" && typeof v === "string")) as Record<string, string>;

export async function recordExpenseAction(form: FormData) {
  return run("Expense recorded.", async ({ ctx, ip }) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    return (await recordExpense(ctx, formFields(form) as never, form.get("receipt"), ip)).id;
  });
}

export async function updateExpenseAction(expenseId: string, form: FormData) {
  return run("Expense updated.", async ({ ctx, ip }) => {
    if (!(form instanceof FormData)) throw new Error("Bad request");
    await updateExpense(ctx, id.parse(expenseId), formFields(form) as never, form.get("receipt"), ip);
  });
}

export async function voidExpenseAction(expenseId: string, input: unknown) {
  return run("Expense voided.", async ({ ctx, ip }) => {
    await voidExpense(ctx, id.parse(expenseId), plain.parse(input) as never, ip);
  });
}

export async function saveExpenseCategoryAction(categoryId: string | null, input: unknown) {
  return run("Category saved.", async ({ ctx, ip }) => {
    await saveCategory(ctx, categoryId === null ? null : id.parse(categoryId), plain.parse(input) as never, ip);
  });
}

export async function saveRecurringAction(recurringId: string | null, input: unknown) {
  return run(recurringId ? "Recurring bill updated." : "Recurring bill added.", async ({ ctx, ip }) => {
    if (recurringId) return void (await updateRecurring(ctx, id.parse(recurringId), plain.parse(input) as never, ip));
    await createRecurring(ctx, plain.parse(input) as never, ip);
  });
}

export async function recurringStateAction(recurringId: string, input: unknown) {
  const msg = { pause: "Recurring bill paused.", resume: "Recurring bill resumed.", end: "Recurring bill ended." } as Record<string, string>;
  const a = (plain.parse(input) as { action?: string }).action ?? "";
  return run(msg[a] ?? "Saved.", async ({ ctx, ip }) => {
    await setRecurringState(ctx, id.parse(recurringId), plain.parse(input) as never, ip);
  });
}

// ── Tenant portal access ──
export async function inviteTenantPortalAction(tenantId: string) {
  let sent = false;
  const r = await run("Portal invite sent.", async ({ ctx, ip }) => {
    const { inviteToPortal } = await import("@/server/portal/auth");
    ({ sent } = await inviteToPortal(ctx, id.parse(tenantId), ip));
  });
  return r.ok && !sent ? { ...r, warn: true, message: "The invite email didn't go out. Check Admin → Email, then press Resend Invite." } : r;
}

export async function disableTenantPortalAction(tenantId: string) {
  return run("Portal access turned off.", async ({ ctx, ip }) => {
    const { disablePortal } = await import("@/server/portal/auth");
    await disablePortal(ctx, id.parse(tenantId), ip);
  });
}

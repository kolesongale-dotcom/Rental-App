"use client";

import { useState } from "react";
import { Ban, Banknote, Mail, Printer, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CopyButton } from "@/components/shared/copy-button";
import { AdjustInvoiceSheet, VoidInvoiceDialog } from "@/components/lt/invoice-sheets";
import { RecordPaymentSheet } from "@/components/lt/payment-sheets";
import { useSubmit } from "@/components/lt/form";
import { formatCents } from "@/lib/money";
import type { PaymentDeps } from "@/server/lt/payments";
import { sendReminderAction } from "@/app/(staff)/lt/actions";

type Invoice = { id: string; number: string; status: string; totalCents: number; paidCents: number; balanceCents: number; paymentLinkUrl: string | null };

export function InvoiceActions({
  invoice,
  can,
  payment,
  tenantName,
}: {
  invoice: Invoice;
  can: { adjust: boolean; void: boolean; remind: boolean };
  /** Present when the user can record payments and this invoice is open. */
  payment: PaymentDeps | null;
  tenantName: string | null;
}) {
  const [open, setOpen] = useState<"adjust" | "void" | "payment" | "remind" | null>(null);
  const close = (o: boolean) => !o && setOpen(null);
  const remind = useSubmit(() => setOpen(null));
  const isVoid = invoice.status === "void";
  const owing = !isVoid && invoice.balanceCents > 0;
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {payment && owing && (
        <Button onClick={() => setOpen("payment")}>
          <Banknote className="size-4" /> Record Payment
        </Button>
      )}
      {can.remind && owing && (
        <Button variant="outline" onClick={() => setOpen("remind")}>
          <Mail className="size-4" /> Send Reminder
        </Button>
      )}
      {invoice.paymentLinkUrl && owing && <CopyButton value={invoice.paymentLinkUrl} label="Copy Payment Link" withText />}
      <Button variant="outline" onClick={() => window.print()}>
        <Printer className="size-4" /> Print
      </Button>
      {can.adjust && !isVoid && (
        <Button variant="outline" onClick={() => setOpen("adjust")}>
          <SlidersHorizontal className="size-4" /> Adjust
        </Button>
      )}
      {can.void && !isVoid && invoice.paidCents === 0 && (
        <Button variant="outline" className="text-destructive" onClick={() => setOpen("void")}>
          <Ban className="size-4" /> Void
        </Button>
      )}
      {open === "payment" && payment && <RecordPaymentSheet deps={payment} invoiceId={invoice.id} open onOpenChange={close} />}
      {open === "adjust" && <AdjustInvoiceSheet invoice={invoice} open onOpenChange={close} />}
      {open === "void" && <VoidInvoiceDialog invoice={invoice} open onOpenChange={close} />}
      {open === "remind" && (
        <ConfirmDialog
          open
          onOpenChange={close}
          title="Send reminder"
          description={
            <>
              Email {tenantName ?? "the tenant"} and any co-tenants a reminder that {formatCents(invoice.balanceCents)} is due on {invoice.number}
              {invoice.paymentLinkUrl ? ", with the payment link" : ""}? You can send one reminder per invoice each day.
            </>
          }
          confirmLabel="Send Reminder"
          pending={remind.pending}
          onConfirm={() => remind.submit(() => sendReminderAction(invoice.id))}
        />
      )}
    </div>
  );
}

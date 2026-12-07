"use client";

import { useState } from "react";
import { Ban, Check, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReviewPaymentDialog, VoidPaymentDialog } from "@/components/lt/payment-sheets";

type Payment = { id: string; number: string; amountCents: number; status: string };

export function PaymentActions({ payment, can }: { payment: Payment; can: { verify: boolean; void: boolean } }) {
  const [open, setOpen] = useState<"void" | "confirm" | "reject" | null>(null);
  const close = (o: boolean) => !o && setOpen(null);
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {payment.status === "pending" && can.verify && (
        <>
          <Button onClick={() => setOpen("confirm")}>
            <Check className="size-4" /> Confirm
          </Button>
          <Button variant="outline" className="text-destructive" onClick={() => setOpen("reject")}>
            <X className="size-4" /> Reject
          </Button>
        </>
      )}
      <Button variant="outline" onClick={() => window.print()}>
        <Printer className="size-4" /> Print Receipt
      </Button>
      {payment.status === "confirmed" && can.void && (
        <Button variant="outline" className="text-destructive" onClick={() => setOpen("void")}>
          <Ban className="size-4" /> Void
        </Button>
      )}
      {open === "void" && <VoidPaymentDialog payment={payment} open onOpenChange={close} />}
      {(open === "confirm" || open === "reject") && <ReviewPaymentDialog payment={payment} decision={open} open onOpenChange={close} />}
    </div>
  );
}

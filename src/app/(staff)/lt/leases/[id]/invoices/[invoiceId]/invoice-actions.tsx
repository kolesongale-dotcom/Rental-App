"use client";

import { useState } from "react";
import { Ban, Printer, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/shared/copy-button";
import { AdjustInvoiceSheet, VoidInvoiceDialog } from "@/components/lt/invoice-sheets";

type Invoice = { id: string; number: string; status: string; totalCents: number; paidCents: number; paymentLinkUrl: string | null };

export function InvoiceActions({ invoice, can }: { invoice: Invoice; can: { adjust: boolean; void: boolean } }) {
  const [open, setOpen] = useState<"adjust" | "void" | null>(null);
  const isVoid = invoice.status === "void";
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {invoice.paymentLinkUrl && !isVoid && <CopyButton value={invoice.paymentLinkUrl} label="Copy Payment Link" withText />}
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
      {open === "adjust" && <AdjustInvoiceSheet invoice={invoice} open onOpenChange={(o) => !o && setOpen(null)} />}
      {open === "void" && <VoidInvoiceDialog invoice={invoice} open onOpenChange={(o) => !o && setOpen(null)} />}
    </div>
  );
}

"use client";

import { useState } from "react";
import { ArrowRightLeft, Banknote, EllipsisVertical, FilePlus, LogOut, Pencil, PiggyBank, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DepositSettlementSheet, LeaseEditSheet, MoveOutSheet, RenewLeaseSheet, type LeaseSummary, type SettlementValue } from "@/components/lt/lease-action-sheets";
import { ManualInvoiceSheet } from "@/components/lt/invoice-sheets";
import { RecordPaymentSheet } from "@/components/lt/payment-sheets";
import type { LeasableUnit } from "@/server/portfolio";
import type { PaymentDeps } from "@/server/lt/payments";

type Sheet = "edit" | "renew" | "move_out" | "transfer" | "deposit" | "invoice" | "payment";
export type LeaseActionCan = { update: boolean; renew: boolean; moveOut: boolean; transfer: boolean; invoice: boolean };

// Adapted from OpenKOS (Apache-2.0): lease workspace header actions.
export function LeaseActions({
  lease,
  settlement,
  can,
  units,
  today,
  payment,
}: {
  lease: LeaseSummary;
  settlement: SettlementValue;
  can: LeaseActionCan;
  units: LeasableUnit[];
  today: string;
  /** Present when the user can record payments and the lease has something open. */
  payment: PaymentDeps | null;
}) {
  const [open, setOpen] = useState<Sheet | null>(null);
  const live = lease.status === "active" || lease.status === "expired";
  const canSettle = can.moveOut && lease.status === "terminated" && lease.depositCents > 0 && settlement?.status !== "settled";
  const close = (o: boolean) => !o && setOpen(null);
  const menu = [
    can.update && { key: "edit" as const, label: "Edit Lease", icon: Pencil },
    can.invoice && { key: "invoice" as const, label: "New Invoice", icon: FilePlus },
    live && can.renew && lease.endDate && { key: "renew" as const, label: "Renew", icon: RefreshCw },
    live && can.transfer && { key: "transfer" as const, label: "Move to Another Unit", icon: ArrowRightLeft },
    canSettle && { key: "deposit" as const, label: settlement ? "Continue Deposit Settlement" : "Settle Deposit", icon: PiggyBank },
  ].filter(Boolean) as { key: Sheet; label: string; icon: typeof Pencil }[];

  return (
    <>
      {payment && (
        <Button onClick={() => setOpen("payment")}>
          <Banknote className="size-4" /> Record Payment
        </Button>
      )}
      {live && can.moveOut && (
        <Button variant="outline" onClick={() => setOpen("move_out")}>
          <LogOut className="size-4" /> Move Out
        </Button>
      )}
      {canSettle && (
        <Button variant="outline" onClick={() => setOpen("deposit")}>
          <PiggyBank className="size-4" /> {settlement ? "Continue Settlement" : "Settle Deposit"}
        </Button>
      )}
      {menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="More lease actions">
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menu.map((m, i) => (
              <div key={m.key}>
                {i > 0 && m.key === "renew" && <DropdownMenuSeparator />}
                <DropdownMenuItem onSelect={() => setOpen(m.key)}>
                  <m.icon className="size-4" /> {m.label}
                </DropdownMenuItem>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {open === "edit" && <LeaseEditSheet lease={lease} open onOpenChange={close} />}
      {open === "renew" && <RenewLeaseSheet lease={lease} open onOpenChange={close} />}
      {(open === "move_out" || open === "transfer") && <MoveOutSheet lease={lease} open mode={open} units={units} today={today} onOpenChange={close} />}
      {open === "deposit" && <DepositSettlementSheet lease={lease} settlement={settlement} open today={today} onOpenChange={close} />}
      {open === "payment" && payment && <RecordPaymentSheet deps={payment} open onOpenChange={close} />}
      {open === "invoice" && <ManualInvoiceSheet leaseId={lease.id} today={today} open onOpenChange={close} />}
    </>
  );
}

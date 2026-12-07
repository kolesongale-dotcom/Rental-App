"use client";

import { useState } from "react";
import { Archive, Home, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { TenantFormSheet } from "@/components/lt/tenant-form-sheet";
import { LeaseFormSheet } from "@/components/lt/lease-form-sheet";
import type { TenantView } from "@/server/lt/tenants";
import type { LeasableUnit } from "@/server/portfolio";
import { tenantStatusAction } from "../../actions";

export function TenantActions({
  tenant,
  can,
  units,
  today,
}: {
  tenant: TenantView;
  can: { update: boolean; archive: boolean; assign: boolean };
  units: LeasableUnit[];
  today: string;
}) {
  const [open, setOpen] = useState<"edit" | "assign" | "archive" | "restore" | null>(null);
  const { submit, pending } = useSubmit(() => setOpen(null));
  const close = (o: boolean) => !o && setOpen(null);
  return (
    <>
      {can.assign && !tenant.activeLease && tenant.status === "active" && (
        <Button variant="outline" onClick={() => setOpen("assign")}>
          <Home className="size-4" /> Assign Unit
        </Button>
      )}
      {can.update && !tenant.archived && (
        <Button variant="outline" onClick={() => setOpen("edit")}>
          <Pencil className="size-4" /> Edit
        </Button>
      )}
      {can.archive && !tenant.archived && !tenant.activeLease && (
        <Button variant="outline" className="text-destructive" onClick={() => setOpen("archive")}>
          <Archive className="size-4" /> Archive
        </Button>
      )}
      {can.update && tenant.archived && (
        <Button variant="outline" onClick={() => setOpen("restore")}>
          <RotateCcw className="size-4" /> Restore
        </Button>
      )}
      {open === "edit" && <TenantFormSheet tenant={tenant} open onOpenChange={close} />}
      {open === "assign" && (
        <LeaseFormSheet
          open
          onOpenChange={close}
          units={units}
          tenants={[{ id: tenant.id, name: tenant.name, phone: tenant.phone, email: tenant.email }]}
          tenantId={tenant.id}
          today={today}
        />
      )}
      <ConfirmDialog
        open={open === "archive" || open === "restore"}
        onOpenChange={close}
        title={open === "archive" ? "Archive tenant" : "Restore tenant"}
        description={
          <>
            {open === "archive" ? "Archive" : "Restore"} <span className="font-medium">{tenant.name}</span>?
            {open === "archive" && " Their lease and payment history is kept."}
          </>
        }
        confirmLabel={open === "archive" ? "Archive" : "Restore"}
        destructive={open === "archive"}
        pending={pending}
        onConfirm={() => submit(() => tenantStatusAction(tenant.id, open === "archive" ? "archive" : "restore"))}
      />
    </>
  );
}

"use client";

import { useState } from "react";
import { Archive, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { PropertyFormSheet, type PropertyFormValue } from "@/components/lt/property-form-sheet";
import { propertyStatusAction } from "../../actions";

export function PropertyActions({ property, archived, can }: { property: PropertyFormValue; archived: boolean; can: { update: boolean; archive: boolean } }) {
  const [open, setOpen] = useState<"edit" | "archive" | "restore" | null>(null);
  const { submit, pending } = useSubmit(() => setOpen(null));
  return (
    <>
      {can.update && !archived && (
        <Button variant="outline" onClick={() => setOpen("edit")}>
          <Pencil className="size-4" /> Edit
        </Button>
      )}
      {can.archive && !archived && (
        <Button variant="outline" className="text-destructive" onClick={() => setOpen("archive")}>
          <Archive className="size-4" /> Archive
        </Button>
      )}
      {can.update && archived && (
        <Button variant="outline" onClick={() => setOpen("restore")}>
          <RotateCcw className="size-4" /> Restore
        </Button>
      )}
      {open === "edit" && <PropertyFormSheet property={property} open onOpenChange={(o) => !o && setOpen(null)} />}
      <ConfirmDialog
        open={open === "archive" || open === "restore"}
        onOpenChange={(o) => !o && setOpen(null)}
        title={open === "archive" ? "Archive property" : "Restore property"}
        description={
          open === "archive" ? (
            <>
              Archive <span className="font-medium">{property.name}</span>? It is hidden from pickers but its history is kept. Properties with active leases
              can&apos;t be archived.
            </>
          ) : (
            <>
              Restore <span className="font-medium">{property.name}</span>?
            </>
          )
        }
        confirmLabel={open === "archive" ? "Archive" : "Restore"}
        destructive={open === "archive"}
        pending={pending}
        onConfirm={() => submit(() => propertyStatusAction(property.id, open === "archive" ? "archive" : "restore"))}
      />
    </>
  );
}

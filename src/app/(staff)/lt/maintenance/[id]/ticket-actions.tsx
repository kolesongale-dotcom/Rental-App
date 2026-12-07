"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, EllipsisVertical, Pencil, Play, Trash2, UserCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AssignTicketDialog, DeleteTicketDialog, EditTicketSheet, TicketStatusDialog, type TicketFacts } from "@/components/lt/maintenance-sheets";
import type { TicketCan } from "@/components/lt/tickets-table";

type Kind = "edit" | "in_progress" | "resolved" | "cancelled" | "assign" | "delete";

export function TicketActions({
  ticket,
  can,
  staff,
  selfId,
}: {
  ticket: TicketFacts;
  can: TicketCan;
  staff: { id: string; name: string; role: string }[];
  selfId: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const close = (o: boolean) => !o && setKind(null);
  const open = ticket.status === "reported" || ticket.status === "in_progress";
  const canSelf = can.update && staff.some((s) => s.id === selfId) && ticket.assignee?.id !== selfId;
  return (
    <>
      {can.update && ticket.status === "reported" && (
        <Button onClick={() => setKind("in_progress")}>
          <Play className="size-4" /> Start
        </Button>
      )}
      {can.update && ticket.status === "in_progress" && (
        <Button onClick={() => setKind("resolved")}>
          <CheckCircle2 className="size-4" /> Resolve
        </Button>
      )}
      {open && (can.assign || canSelf) && (
        <Button variant="outline" onClick={() => setKind("assign")}>
          {can.assign ? <UserPlus className="size-4" /> : <UserCheck className="size-4" />} {can.assign ? "Assign" : "Assign to Me"}
        </Button>
      )}
      {(can.update || can.delete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="More ticket actions">
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {can.update && (
              <DropdownMenuItem onSelect={() => setKind("edit")}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {can.update && open && (
              <DropdownMenuItem onSelect={() => setKind("cancelled")}>
                <Ban className="size-4" /> Cancel Ticket
              </DropdownMenuItem>
            )}
            {can.delete && (
              <DropdownMenuItem variant="destructive" onSelect={() => setKind("delete")}>
                <Trash2 className="size-4" /> Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {kind === "edit" && <EditTicketSheet ticket={ticket} open onOpenChange={close} />}
      {(kind === "in_progress" || kind === "resolved" || kind === "cancelled") && <TicketStatusDialog ticket={ticket} status={kind} open onOpenChange={close} />}
      {kind === "assign" && <AssignTicketDialog ticket={ticket} staff={staff} canAssignOthers={can.assign} selfId={selfId} open onOpenChange={close} />}
      {kind === "delete" && <DeleteTicketDialog ticket={ticket} open onOpenChange={close} onDeleted={() => router.push("/lt/maintenance")} />}
    </>
  );
}

"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ManagedUser } from "@/server/admin/users";
import { ConfirmUserOp, RowActions } from "../users-table";
import { UserFormSheet, type PropertyOption, type RoleOption } from "../user-form-sheet";

export function UserWorkspaceActions({
  user,
  can,
  roles,
  properties,
  isSelf,
}: {
  user: ManagedUser;
  can: { invite: boolean; update: boolean; disable: boolean };
  roles: RoleOption[];
  properties: PropertyOption[];
  isSelf: boolean;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ user: ManagedUser; op: "disable" | "restore" | "reset" | "resend" } | null>(null);
  return (
    <>
      {can.update && (
        <Button size="sm" variant="outline" className="bg-card" onClick={() => setEditOpen(true)}>
          <Pencil className="size-4" /> Edit
        </Button>
      )}
      <RowActions user={user} can={can} isSelf={isSelf} onEdit={() => setEditOpen(true)} onAsk={(op) => setConfirm({ user, op })} />
      {editOpen && (
        <UserFormSheet user={user} open={editOpen} onOpenChange={setEditOpen} roles={roles} properties={properties} isSelf={isSelf} />
      )}
      <ConfirmUserOp state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

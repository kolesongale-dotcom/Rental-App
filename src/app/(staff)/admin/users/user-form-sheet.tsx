"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { InputError } from "@/components/shared/input-error";
import type { ManagedUser } from "@/server/admin/users";
import { inviteUserAction, updateUserAction } from "../actions";

export type RoleOption = { id: string; key: string; name: string; allProperties: boolean };
export type PropertyOption = { id: string; name: string };

// Adapted from OpenKOS (Apache-2.0): invite / edit user sheet. One role per user (DECISIONS D-028).
export function UserFormSheet({
  user,
  open,
  onOpenChange,
  roles,
  properties,
  isSelf,
}: {
  user: ManagedUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleOption[];
  properties: PropertyOption[];
  isSelf: boolean;
}) {
  const isEdit = Boolean(user);
  const action = isEdit ? updateUserAction.bind(null, user!.id) : inviteUserAction;
  const [state, formAction, pending] = useActionState(action, {});
  const [roleId, setRoleId] = useState(user?.role?.id ?? roles.find((r) => r.key === "staff")?.id ?? roles[0]?.id ?? "");
  const [selected, setSelected] = useState<string[]>(user?.properties.map((p) => p.id) ?? []);
  const role = roles.find((r) => r.id === roleId);
  // A user's current role may not be one the actor can hand out; show it read-only.
  const lockedRole = isEdit && user?.role && !roles.some((r) => r.id === user.role!.id);

  useEffect(() => {
    if (state.ok) {
      if (state.warn) toast.warning(state.message, { duration: 12_000 });
      else toast.success(state.message);
      onOpenChange(false);
    }
  }, [state, onOpenChange]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{isEdit ? "Edit User" : "Invite User"}</SheetTitle>
          <SheetDescription>{isEdit ? "Update access and property assignments" : "Invite a team member"}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4">
          <form action={formAction} className="space-y-6 pt-4 pb-6" noValidate>
            <InputError message={state.errors?.form} />
            <div className="grid gap-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" defaultValue={user?.name} required autoComplete="off" aria-invalid={!!state.errors?.name} />
              <InputError message={state.errors?.name} />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              {isEdit ? (
                <Input id="email" type="email" value={user!.email} readOnly disabled />
              ) : (
                <Input id="email" name="email" type="email" required autoComplete="off" aria-invalid={!!state.errors?.email} />
              )}
              <InputError message={state.errors?.email} />
            </div>

            <fieldset className="grid gap-3">
              <legend className="mb-3 text-sm leading-none font-medium">Role</legend>
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border p-3">
                {lockedRole || isSelf ? (
                  <>
                    <p className="text-sm">{user?.role?.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {isSelf ? "You cannot change your own role." : "Only an owner can change this user's role."}
                    </p>
                    <input type="hidden" name="roleId" value={user?.role?.id ?? ""} />
                  </>
                ) : (
                  roles.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="roleId"
                        value={r.id}
                        checked={roleId === r.id}
                        onChange={() => setRoleId(r.id)}
                        className="size-4 accent-primary"
                      />
                      {r.name}
                    </label>
                  ))
                )}
              </div>
              <InputError message={state.errors?.roleId} />
            </fieldset>

            <fieldset className="grid gap-3">
              <legend className="mb-3 text-sm leading-none font-medium">Assigned Properties</legend>
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border p-3">
                {(lockedRole || isSelf ? user?.role?.allProperties : role?.allProperties) ? (
                  <p className="text-sm text-muted-foreground">All properties (this role can see every property)</p>
                ) : properties.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No properties yet.</p>
                ) : (
                  properties.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        name="propertyIds"
                        value={p.id}
                        checked={selected.includes(p.id)}
                        onCheckedChange={(c) =>
                          setSelected((prev) => (c === true ? [...prev, p.id] : prev.filter((x) => x !== p.id)))
                        }
                      />
                      {p.name}
                    </label>
                  ))
                )}
              </div>
              <InputError message={state.errors?.propertyIds} />
            </fieldset>

            <div className="flex items-center justify-end gap-4 pt-2">
              <Button variant="outline" type="button" onClick={() => onOpenChange(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Spinner />}
                {isEdit ? "Save" : "Send Invite"}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EllipsisVertical, Eye, KeyRound, Pencil, RotateCcw, ShieldOff, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { Heading } from "@/components/shared/heading";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/components/shared/format";
import type { ManagedUser } from "@/server/admin/users";
import { userOperationAction } from "../actions";
import { UserFormSheet, type PropertyOption, type RoleOption } from "./user-form-sheet";

type Op = "disable" | "restore" | "reset" | "resend";
type Can = { invite: boolean; update: boolean; disable: boolean };

const lastLogin = (v: string | null) => (v ? formatDateTime(v) : "Never");
const propertyText = (u: ManagedUser) =>
  u.role?.allProperties ? "All properties" : u.properties.length ? u.properties.map((p) => p.name).join(", ") : "No properties";

function useUserOps() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (op: Op, user: ManagedUser, done?: () => void) =>
    start(async () => {
      const res = await userOperationAction(op, user.id);
      if (res.ok) toast.success(res.message);
      else toast.error(res.errors?.form ?? res.message ?? "Something went wrong.");
      done?.();
      router.refresh();
    });
  return { run, pending };
}

export function RowActions({ user, can, isSelf, onEdit, onAsk }: { user: ManagedUser; can: Can; isSelf: boolean; onEdit: () => void; onAsk: (op: Op) => void }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${user.name}`}>
          <EllipsisVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => router.push(`/admin/users/${user.id}`)}>
          <Eye className="size-4" /> View
        </DropdownMenuItem>
        {can.update && (
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="size-4" /> Edit / Assign Property
          </DropdownMenuItem>
        )}
        {can.update && user.status === "active" && (
          <DropdownMenuItem onSelect={() => onAsk("reset")}>
            <KeyRound className="size-4" /> Reset Password
          </DropdownMenuItem>
        )}
        {can.invite && user.status === "invited" && (
          <DropdownMenuItem onSelect={() => onAsk("resend")}>
            <UserPlus className="size-4" /> Resend Invite Link
          </DropdownMenuItem>
        )}
        {can.disable && user.status === "disabled" && (
          <DropdownMenuItem onSelect={() => onAsk("restore")}>
            <RotateCcw className="size-4" /> Restore Access
          </DropdownMenuItem>
        )}
        {can.disable && user.status !== "disabled" && !isSelf && (
          <DropdownMenuItem variant="destructive" onSelect={() => onAsk("disable")}>
            <ShieldOff className="size-4" /> Disable Access
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const CONFIRM: Record<Op, { title: string; lead: string; field: "name" | "email"; button: string; destructive?: boolean }> = {
  disable: { title: "Disable access", lead: "Disable access for", field: "name", button: "Disable", destructive: true },
  reset: { title: "Reset password", lead: "Send password reset to", field: "email", button: "Send Reset" },
  resend: { title: "Resend invitation", lead: "Resend invitation to", field: "email", button: "Resend" },
  restore: { title: "Restore access", lead: "Restore access for", field: "name", button: "Restore" },
};

export function ConfirmUserOp({ state, onClose }: { state: { user: ManagedUser; op: Op } | null; onClose: () => void }) {
  const { run, pending } = useUserOps();
  const cfg = state ? CONFIRM[state.op] : null;
  return (
    <Dialog open={state !== null} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{cfg?.title}</DialogTitle>
          <DialogDescription>
            {cfg?.lead} <span className="font-medium">{state && state.user[cfg!.field]}</span>?
            {state?.op === "disable" && " They will be signed out everywhere."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant={cfg?.destructive ? "destructive" : "default"} disabled={pending} onClick={() => state && run(state.op, state.user, onClose)}>
            {pending && <Spinner />}
            {cfg?.button}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UserDetailSheet({
  user,
  open,
  onOpenChange,
  can,
  isSelf,
  onEdit,
  onAsk,
}: {
  user: ManagedUser | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  can: Can;
  isSelf: boolean;
  onEdit: (u: ManagedUser) => void;
  onAsk: (u: ManagedUser, op: Op) => void;
}) {
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm">{value}</span>
    </div>
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{user?.name ?? "User"}</SheetTitle>
          <SheetDescription>{user?.email}</SheetDescription>
        </SheetHeader>
        {user && (
          <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto px-4 pt-4 pb-6">
            <div className="space-y-6">
              <section>
                <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Status</h3>
                <StatusBadge domain="user" value={user.status} />
              </section>
              <section>
                <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Account</h3>
                <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                  {row("Name", <span className="font-medium">{user.name}</span>)}
                  {row("Email", user.email)}
                  {row("Role", user.role ? <Badge variant="outline">{user.role.name}</Badge> : "None")}
                  {row("Last login", <span className="tabular-nums">{lastLogin(user.lastLoginAt)}</span>)}
                </div>
              </section>
              <section>
                <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Properties</h3>
                <div className="rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground">
                    {user.role?.allProperties ? "All properties" : user.properties.length ? user.properties.map((p) => p.name).join(", ") : "No properties assigned"}
                  </p>
                </div>
              </section>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-4">
              {can.invite && user.status === "invited" && (
                <Button variant="outline" onClick={() => onAsk(user, "resend")}>
                  <UserPlus className="size-4" /> Resend Invite Link
                </Button>
              )}
              {can.update && (
                <Button variant="outline" onClick={() => onEdit(user)}>
                  <Pencil className="size-4" /> Edit / Assign Property
                </Button>
              )}
              {can.update && user.status === "active" && (
                <Button variant="outline" onClick={() => onAsk(user, "reset")}>
                  <KeyRound className="size-4" /> Reset Password
                </Button>
              )}
              {can.disable && user.status === "disabled" && (
                <Button variant="outline" onClick={() => onAsk(user, "restore")}>
                  <RotateCcw className="size-4" /> Restore Access
                </Button>
              )}
              {can.disable && user.status !== "disabled" && !isSelf && (
                <Button variant="destructive" onClick={() => onAsk(user, "disable")}>
                  <ShieldOff className="size-4" /> Disable Access
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// Adapted from OpenKOS (Apache-2.0): Users index.
export function UsersTable({
  users,
  info,
  params,
  roles,
  properties,
  currentUserId,
  can,
}: {
  users: ManagedUser[];
  info: PageInfo;
  params: Record<string, string>;
  roles: RoleOption[];
  properties: PropertyOption[];
  currentUserId: string;
  can: Can;
}) {
  const table = useTable({ params, defaults: { sort: "name", per_page: "15", page: "1" } });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [viewing, setViewing] = useState<ManagedUser | null>(null);
  const [confirm, setConfirm] = useState<{ user: ManagedUser; op: Op } | null>(null);

  const openInvite = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (u: ManagedUser) => {
    setViewing(null);
    setEditing(u);
    setFormOpen(true);
  };

  const columns: TableColumn<ManagedUser>[] = [
    { key: "name", label: "Name", sortable: true, className: "font-medium" },
    { key: "email", label: "Email", sortable: true, className: "text-muted-foreground" },
    { key: "last_login_at", label: "Last Login", sortable: true, className: "text-muted-foreground", render: (u) => lastLogin(u.lastLoginAt) },
    {
      key: "_role",
      label: "Role",
      render: (u) => (u.role ? <Badge variant="outline">{u.role.name}</Badge> : <span className="text-sm text-muted-foreground">No role</span>),
    },
    { key: "_properties", label: "Assigned Properties", className: "text-muted-foreground", render: propertyText },
    { key: "_status", label: "Status", render: (u) => <StatusBadge domain="user" value={u.status} /> },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (u) => (
        <RowActions user={u} can={can} isSelf={u.id === currentUserId} onEdit={() => openEdit(u)} onAsk={(op) => setConfirm({ user: u, op })} />
      ),
    },
  ];

  return (
    <>
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex items-center justify-between gap-4">
          <Heading title="Users" description="Invite staff and manage access" />
          {can.invite && (
            <Button onClick={openInvite}>
              <UserPlus className="size-4" /> Invite User
            </Button>
          )}
        </div>

        <FilterBar
          filters={[
            {
              key: "status",
              label: "Status",
              options: [
                { value: "active", label: "Active" },
                { value: "invited", label: "Invite pending" },
                { value: "disabled", label: "Disabled" },
              ],
            },
            { key: "role", label: "Role", options: roles.map((r) => ({ value: r.key, label: r.name })) },
          ]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={
            <SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by name or email..." />
          }
        />

        <DataTable
          columns={columns}
          rows={users}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={setViewing}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="users"
          pending={table.pending}
          empty={{
            message: table.searchValue || table.activeFilterCount ? "No users match your search." : "No users yet.",
            action: can.invite ? <Button onClick={openInvite}>Invite a user</Button> : undefined,
          }}
        />
      </div>

      {formOpen && (
        <UserFormSheet
          key={editing?.id ?? "new"}
          user={editing}
          open={formOpen}
          onOpenChange={setFormOpen}
          roles={roles}
          properties={properties}
          isSelf={editing?.id === currentUserId}
        />
      )}
      <UserDetailSheet
        user={viewing}
        open={viewing !== null}
        onOpenChange={(o) => !o && setViewing(null)}
        can={can}
        isSelf={viewing?.id === currentUserId}
        onEdit={openEdit}
        onAsk={(user, op) => setConfirm({ user, op })}
      />
      <ConfirmUserOp state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

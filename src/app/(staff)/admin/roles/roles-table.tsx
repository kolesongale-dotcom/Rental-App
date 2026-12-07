"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Copy, EllipsisVertical, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { Heading } from "@/components/shared/heading";
import { InputError } from "@/components/shared/input-error";
import { StatusBadge } from "@/components/shared/status-badge";
import type { RoleRow } from "@/server/admin/roles";
import { cloneRoleAction, deleteRoleAction } from "../actions";

// Adapted from OpenKOS (Apache-2.0): Roles & Permissions index.
export function RolesTable({ roles, info, params, flash }: { roles: RoleRow[]; info: PageInfo; params: Record<string, string>; flash?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const table = useTable({ params, defaults: { sort: "label", per_page: "15", page: "1" } });
  const [pending, start] = useTransition();
  const [toDelete, setToDelete] = useState<RoleRow | null>(null);
  const [cloneTarget, setCloneTarget] = useState<RoleRow | null>(null);
  const [cloneKey, setCloneKey] = useState("");
  const [cloneError, setCloneError] = useState<string | undefined>();

  useEffect(() => {
    if (flash) {
      toast.success(flash);
      router.replace(pathname, { scroll: false });
    }
  }, [flash, pathname, router]);

  const doDelete = () =>
    start(async () => {
      if (!toDelete) return;
      const res = await deleteRoleAction(toDelete.id);
      if (res.ok) toast.success(res.message);
      else toast.error(res.errors?.form ?? res.message ?? "Could not delete the role.");
      setToDelete(null);
      router.refresh();
    });

  const doClone = () =>
    start(async () => {
      if (!cloneTarget) return;
      const res = await cloneRoleAction(cloneTarget.id, cloneKey);
      if (res.ok) {
        toast.success(res.message);
        setCloneTarget(null);
        router.refresh();
      } else setCloneError(res.errors?.key ?? res.errors?.permissions ?? res.errors?.form ?? res.message);
    });

  const columns: TableColumn<RoleRow>[] = [
    {
      key: "label",
      label: "Role",
      sortable: true,
      render: (r) => (
        <div className="flex items-center gap-2">
          {r.color && <span className="inline-block size-3 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />}
          <span className="font-medium">{r.name}</span>
        </div>
      ),
    },
    {
      key: "_description",
      label: "Description",
      render: (r) => r.description ?? <span className="text-muted-foreground italic">No description</span>,
    },
    {
      key: "_type",
      label: "Type",
      render: (r) => (r.isSystem ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>),
    },
    { key: "users_count", label: "Users", sortable: true, className: "text-muted-foreground tabular-nums", render: (r) => r.usersCount },
    { key: "_perms", label: "Permissions", className: "text-muted-foreground tabular-nums", render: (r) => r.permissionsCount },
    { key: "_status", label: "Status", render: (r) => <StatusBadge domain="role" value={r.isActive ? "active" : "disabled"} /> },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (r) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${r.name}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem asChild>
              <Link href={`/admin/roles/${r.id}`}>
                <Eye className="size-4" /> View
              </Link>
            </DropdownMenuItem>
            {!r.isSystem && (
              <DropdownMenuItem asChild>
                <Link href={`/admin/roles/${r.id}/edit`}>
                  <Pencil className="size-4" /> Edit
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => {
                setCloneTarget(r);
                setCloneKey(`${r.key}-copy`);
                setCloneError(undefined);
              }}
            >
              <Copy className="size-4" /> Clone
            </DropdownMenuItem>
            {!r.isSystem && (
              <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(r)}>
                <Trash2 className="size-4" /> Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <>
      <div className="workspace-enter flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
        <div className="flex items-center justify-between gap-4">
          <Heading title="Roles & Permissions" description="Create and manage custom roles" />
          <Button asChild>
            <Link href="/admin/roles/new">
              <Plus className="size-4" /> Create Role
            </Link>
          </Button>
        </div>
        <FilterBar
          filters={[{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "disabled", label: "Disabled" }] }]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search roles..." />}
        />
        <DataTable
          columns={columns}
          rows={roles}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={(r) => router.push(r.isSystem ? `/admin/roles/${r.id}` : `/admin/roles/${r.id}/edit`)}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="roles"
          pending={table.pending}
          empty={{
            message: "No roles match your search.",
            action: (
              <Button asChild>
                <Link href="/admin/roles/new">Create a role</Link>
              </Button>
            ),
          }}
        />
      </div>

      <Dialog open={toDelete !== null} onOpenChange={(o) => !o && !pending && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete role?</DialogTitle>
            <DialogDescription>
              {toDelete && toDelete.usersCount > 0
                ? `${toDelete.usersCount} user${toDelete.usersCount === 1 ? " has" : "s have"} this role. Move them to another role before deleting it.`
                : "This cannot be undone."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={doDelete} disabled={pending || (toDelete?.usersCount ?? 0) > 0}>
              {pending ? <Spinner /> : <Trash2 className="size-4" />}
              Delete role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cloneTarget !== null} onOpenChange={(o) => !o && !pending && setCloneTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clone role</DialogTitle>
            <DialogDescription>
              Create a copy of &ldquo;{cloneTarget?.name}&rdquo; with its permissions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="clone-key">Role identifier</Label>
            <Input id="clone-key" value={cloneKey} onChange={(e) => setCloneKey(e.target.value)} placeholder="e.g. leasing-staff-copy" aria-invalid={!!cloneError} />
            <InputError message={cloneError} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloneTarget(null)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={doClone} disabled={!cloneKey || pending}>
              {pending ? <Spinner /> : <Copy className="size-4" />}
              Clone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

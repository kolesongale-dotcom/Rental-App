"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, EllipsisVertical, Eye, Home, Pencil, RotateCcw, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { Heading } from "@/components/shared/heading";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { TenantFormSheet } from "@/components/lt/tenant-form-sheet";
import { LeaseFormSheet } from "@/components/lt/lease-form-sheet";
import { termText } from "@/components/lt/lease-format";
import { formatCents } from "@/lib/money";
import { formatISODate } from "@/lib/dates";
import type { TenantView, AssignableTenant } from "@/server/lt/tenants";
import type { LeasableUnit } from "@/server/portfolio";
import { tenantStatusAction } from "../actions";

type Can = { create: boolean; update: boolean; archive: boolean; assign: boolean };

function TenantDetailSheet({ tenant, onOpenChange, can, onEdit, onAssign }: { tenant: TenantView | null; onOpenChange: (o: boolean) => void; can: Can; onEdit: () => void; onAssign: () => void }) {
  const router = useRouter();
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm">{value || "—"}</span>
    </div>
  );
  const l = tenant?.activeLease;
  return (
    <Sheet open={tenant !== null} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{tenant?.name}</SheetTitle>
          <SheetDescription>{tenant?.phone ?? tenant?.email ?? "Tenant"}</SheetDescription>
        </SheetHeader>
        {tenant && (
          <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto px-4 pt-2 pb-6">
            <div className="space-y-6">
              <StatusBadge domain="tenant" value={tenant.status} />
              <section>
                <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Contact</h3>
                <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                  {row("Phone", tenant.phone)}
                  {row("Email", tenant.email)}
                  {row("Date of birth", tenant.dateOfBirth && formatISODate(tenant.dateOfBirth))}
                  {row("Emergency contact", [tenant.emergencyContactName, tenant.emergencyContactPhone].filter(Boolean).join(" · "))}
                </div>
              </section>
              <section>
                <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Current lease</h3>
                {l ? (
                  <div className="space-y-3 rounded-lg border p-4">
                    {row("Unit", `${l.property.name} · ${l.unit.name}`)}
                    {row("Term", termText(l))}
                    {row("Rent", formatCents(l.rentCents))}
                    {l.tenants.length > 1 && row("Shared with", l.tenants.filter((t) => t.id !== tenant.id).map((t) => t.name).join(", "))}
                  </div>
                ) : (
                  <p className="rounded-lg border p-4 text-sm text-muted-foreground">No active lease.</p>
                )}
              </section>
            </div>
            <div className="flex flex-wrap justify-end gap-3">
              {can.update && !tenant.archived && (
                <Button variant="outline" onClick={onEdit}>
                  <Pencil className="size-4" /> Edit
                </Button>
              )}
              {can.assign && !l && tenant.status === "active" && (
                <Button variant="outline" onClick={onAssign}>
                  <Home className="size-4" /> Assign Unit
                </Button>
              )}
              {l && (
                <Button variant="outline" onClick={() => router.push(`/lt/leases/${l.id}`)}>
                  View Lease
                </Button>
              )}
              <Button onClick={() => router.push(`/lt/tenants/${tenant.id}`)}>
                <Eye className="size-4" /> Open Tenant
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// Adapted from OpenKOS (Apache-2.0): Tenants index with detail, form and assign-unit sheets.
export function TenantsTable({
  rows,
  info,
  params,
  can,
  units,
  tenants,
  today,
}: {
  rows: TenantView[];
  info: PageInfo;
  params: Record<string, string>;
  can: Can;
  units: LeasableUnit[];
  tenants: AssignableTenant[];
  today: string;
}) {
  const router = useRouter();
  const table = useTable({ params, defaults: { sort: "name", per_page: "15", page: "1" } });
  const [viewing, setViewing] = useState<TenantView | null>(null);
  const [form, setForm] = useState<{ open: boolean; tenant: TenantView | null }>({ open: false, tenant: null });
  const [assigning, setAssigning] = useState<TenantView | null>(null);
  const [confirm, setConfirm] = useState<{ t: TenantView; op: "archive" | "restore" } | null>(null);
  const { submit, pending } = useSubmit(() => setConfirm(null));

  const columns: TableColumn<TenantView>[] = [
    { key: "name", label: "Name", sortable: true, className: "font-medium", render: (t) => `${t.lastName}, ${t.firstName}` },
    { key: "phone", label: "Phone", sortable: true, className: "text-muted-foreground tabular-nums whitespace-nowrap", render: (t) => t.phone ?? "—" },
    { key: "email", label: "Email", sortable: true, className: "text-muted-foreground", render: (t) => t.email ?? "—" },
    {
      key: "_lease",
      label: "Unit",
      render: (t) =>
        t.activeLease ? (
          <span>
            {t.activeLease.unit.name}
            <span className="block text-xs text-muted-foreground">{t.activeLease.property.name}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">No active lease</span>
        ),
    },
    { key: "_status", label: "Status", render: (t) => <StatusBadge domain="tenant" value={t.status} /> },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (t) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${t.name}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onSelect={() => router.push(`/lt/tenants/${t.id}`)}>
              <Eye className="size-4" /> View
            </DropdownMenuItem>
            {can.update && !t.archived && (
              <DropdownMenuItem onSelect={() => setForm({ open: true, tenant: t })}>
                <Pencil className="size-4" /> Edit
              </DropdownMenuItem>
            )}
            {can.assign && !t.activeLease && t.status === "active" && (
              <DropdownMenuItem onSelect={() => setAssigning(t)}>
                <Home className="size-4" /> Assign Unit
              </DropdownMenuItem>
            )}
            {can.archive && !t.archived && !t.activeLease && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ t, op: "archive" })}>
                <Archive className="size-4" /> Archive
              </DropdownMenuItem>
            )}
            {can.update && t.archived && (
              <DropdownMenuItem onSelect={() => setConfirm({ t, op: "restore" })}>
                <RotateCcw className="size-4" /> Restore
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
          <Heading title="Tenants" description="People who rent from you" />
          {can.create && (
            <Button onClick={() => setForm({ open: true, tenant: null })}>
              <UserPlus className="size-4" /> Add Tenant
            </Button>
          )}
        </div>
        <FilterBar
          filters={[
            {
              key: "status",
              label: "Statuses",
              options: [
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
                { value: "archived", label: "Archived" },
              ],
            },
            {
              key: "lease",
              label: "Lease",
              options: [
                { value: "active", label: "Has active lease" },
                { value: "none", label: "No active lease" },
              ],
            },
          ]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search by name, phone or email..." />}
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={setViewing}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="tenants"
          pending={table.pending}
          empty={{
            message: table.searchValue || table.activeFilterCount ? "No tenants match your search." : "No tenants yet.",
            action: can.create ? <Button onClick={() => setForm({ open: true, tenant: null })}>Add a tenant</Button> : undefined,
          }}
        />
      </div>
      <TenantDetailSheet
        tenant={viewing}
        can={can}
        onOpenChange={(o) => !o && setViewing(null)}
        onEdit={() => viewing && (setForm({ open: true, tenant: viewing }), setViewing(null))}
        onAssign={() => viewing && (setAssigning(viewing), setViewing(null))}
      />
      {form.open && <TenantFormSheet key={form.tenant?.id ?? "new"} tenant={form.tenant} open={form.open} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />}
      {assigning && (
        <LeaseFormSheet
          open
          onOpenChange={(o) => !o && setAssigning(null)}
          units={units}
          tenants={tenants.some((t) => t.id === assigning.id) ? tenants : [{ id: assigning.id, name: assigning.name, phone: assigning.phone, email: assigning.email }, ...tenants]}
          tenantId={assigning.id}
          today={today}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.op === "archive" ? "Archive tenant" : "Restore tenant"}
        description={
          <>
            {confirm?.op === "archive" ? "Archive" : "Restore"} <span className="font-medium">{confirm?.t.name}</span>?
            {confirm?.op === "archive" && " Their lease and payment history is kept."}
          </>
        }
        confirmLabel={confirm?.op === "archive" ? "Archive" : "Restore"}
        destructive={confirm?.op === "archive"}
        pending={pending}
        onConfirm={() => confirm && submit(() => tenantStatusAction(confirm.t.id, confirm.op))}
      />
    </>
  );
}

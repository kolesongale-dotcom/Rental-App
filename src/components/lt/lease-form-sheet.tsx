"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InputError } from "@/components/shared/input-error";
import { centsToInput, formatCents } from "@/lib/money";
import { billingLabel, BILLING_STRATEGIES } from "@/lib/leases/schedule";
import { ordinal } from "@/lib/dates";
import { createLeaseAction } from "@/app/(staff)/lt/actions";
import type { LeasableUnit } from "@/server/portfolio";
import type { AssignableTenant } from "@/server/lt/tenants";
import { DateInput, Field, FormSheet, MoneyInput, SectionTitle, useSubmit } from "./form";

const DUE_DAYS = [1, 5, 10, 15, 20, 25].map((d) => ({ value: String(d), label: ordinal(d) })).concat({ value: "31", label: "Last day of month" });

/**
 * Assign tenant(s) to a unit, i.e. start a lease (adapted from OpenKOS
 * AssignTenantSheet, Apache-2.0). Opened from a unit (unit fixed), a tenant
 * (tenant preselected) or the leases page. If the unit already has an active
 * lease the tenants join it, so the lease terms are hidden.
 */
export function LeaseFormSheet({
  open,
  onOpenChange,
  units,
  tenants,
  unitId: fixedUnitId,
  tenantId,
  today,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  units: LeasableUnit[];
  tenants: AssignableTenant[];
  unitId?: string;
  tenantId?: string;
  today: string;
}) {
  const router = useRouter();
  const [unitId, setUnitId] = useState(fixedUnitId ?? "");
  const unit = units.find((u) => u.id === unitId);
  const [tenantIds, setTenantIds] = useState<string[]>(tenantId ? [tenantId] : []);
  const [search, setSearch] = useState("");
  const [v, setV] = useState({
    startDate: today,
    endDate: "",
    // Holdover is the normal outcome for a long-term unit (D-080).
    continuesMonthToMonth: true,
    rent: unit?.rate ? centsToInput(unit.rate.amountCents) : "",
    billingInterval: unit?.rate?.interval ?? "month",
    billingCount: String(unit?.rate?.intervalCount ?? 1),
    billingStrategy: "advance",
    dueDay: "1",
    prorate: true,
    deposit: "",
    depositReceivedOn: "",
    paymentLinkUrl: "",
    notes: "",
  });
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (r.values?.id) router.push(`/lt/leases/${r.values.id}`);
  });

  const pickUnit = (id: string) => {
    setUnitId(id);
    const u = units.find((x) => x.id === id);
    if (u?.rate && !v.rent) {
      setV((p) => ({ ...p, rent: centsToInput(u.rate!.amountCents), billingInterval: u.rate!.interval, billingCount: String(u.rate!.intervalCount) }));
    }
  };

  const joining = Boolean(unit?.hasActiveLease);
  // A unit that also takes guest stays can't roll over (D-081): its lease must end.
  const seasonal = unit?.kind === "both";
  const rolls = !seasonal && v.continuesMonthToMonth;
  const seatsLeft = unit?.capacity != null ? unit.capacity - unit.occupied : null;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? tenants.filter((t) => `${t.name} ${t.email ?? ""} ${t.phone ?? ""}`.toLowerCase().includes(q)) : tenants;
  }, [tenants, search]);
  const byProperty = useMemo(() => {
    const m = new Map<string, LeasableUnit[]>();
    for (const u of units) m.set(u.propertyName, [...(m.get(u.propertyName) ?? []), u]);
    return [...m];
  }, [units]);

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={joining ? "Add Tenant to Lease" : "Assign Tenant"}
      description={joining ? "The selected tenants join the unit's current lease" : "Start a lease: who, where, when and how much"}
      pending={pending}
      submitLabel={joining ? "Add to Lease" : "Create Lease"}
      formError={errors.form}
      onSubmit={() =>
        submit(() =>
          createLeaseAction({
            unitId,
            tenantIds,
            ...v,
            continuesMonthToMonth: rolls,
            endDate: v.endDate || undefined,
            depositReceivedOn: v.depositReceivedOn || undefined,
            deposit: v.deposit || undefined,
            rent: joining ? undefined : v.rent,
          }),
        )
      }
    >
      <section className="space-y-4">
        <SectionTitle n={1}>Who and where</SectionTitle>
        <Field id="unitId" label="Unit" error={errors.unitId}>
          <Select value={unitId} onValueChange={pickUnit} disabled={Boolean(fixedUnitId)}>
            <SelectTrigger id="unitId" className="w-full" aria-invalid={!!errors.unitId}>
              <SelectValue placeholder="Choose a unit" />
            </SelectTrigger>
            <SelectContent>
              {byProperty.map(([property, list]) => (
                <SelectGroup key={property}>
                  <SelectLabel>{property}</SelectLabel>
                  {list.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                      {u.hasActiveLease ? ` · leased (${u.occupied}${u.capacity ? `/${u.capacity}` : ""})` : " · vacant"}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {joining && (
          <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            This unit already has an active lease. The tenants you pick become co-tenants on it; rent and dates stay as they are.
            {seatsLeft !== null && ` ${seatsLeft} more tenant${seatsLeft === 1 ? "" : "s"} can be added.`}
          </p>
        )}
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm leading-none font-medium">Tenants</legend>
          <Input placeholder="Search tenants..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tenants" />
          <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border p-2" id="tenantIds" tabIndex={-1}>
            {filtered.length === 0 ? (
              <p className="p-2 text-sm text-muted-foreground">
                {tenants.length === 0 ? "No tenants without a lease. Add the tenant first on the Tenants page." : "No tenants match."}
              </p>
            ) : (
              filtered.map((t) => (
                <label key={t.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50">
                  <Checkbox
                    checked={tenantIds.includes(t.id)}
                    onCheckedChange={(c) => setTenantIds((prev) => (c === true ? [...prev, t.id] : prev.filter((x) => x !== t.id)))}
                  />
                  <span className="font-medium">{t.name}</span>
                  <span className="truncate text-muted-foreground">{t.phone ?? t.email ?? ""}</span>
                  {tenantIds[0] === t.id && !joining && <span className="ml-auto text-xs text-muted-foreground">Primary</span>}
                </label>
              ))
            )}
          </div>
          <InputError message={errors.tenantIds} />
          {!joining && tenantIds.length > 1 && <p className="text-xs text-muted-foreground">The first tenant you checked is the primary tenant.</p>}
        </fieldset>
      </section>

      {!joining && (
        <>
          <section className="space-y-4">
            <SectionTitle n={2}>Stay and rent</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="startDate" label="Move-in date" error={errors.startDate}>
                <DateInput id="startDate" value={v.startDate} onChange={(x) => set("startDate", x)} invalid={!!errors.startDate} />
              </Field>
              <Field id="endDate" label="Lease end date" error={errors.endDate}>
                <DateInput id="endDate" value={v.endDate} min={v.startDate} onChange={(x) => set("endDate", x)} invalid={!!errors.endDate} />
              </Field>
            </div>
            <label htmlFor="continuesMonthToMonth" className="flex items-start gap-3">
              <Checkbox id="continuesMonthToMonth" checked={rolls} onCheckedChange={(c) => set("continuesMonthToMonth", c === true)} disabled={seasonal} className="mt-0.5" />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">Continues month-to-month after this date</span>
                <span className="block text-xs text-muted-foreground">
                  {seasonal
                    ? "Not for a unit that also takes guest stays: the lease must end so its nights can be booked again."
                    : "Rent keeps being billed each period until someone moves out. Unchecked, the lease expires and billing stops."}
                </span>
              </span>
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="rent" label="Rent" error={errors.rent} className="sm:col-span-1">
                <MoneyInput id="rent" value={v.rent} onChange={(x) => set("rent", x)} invalid={!!errors.rent} />
              </Field>
              <Field id="billingCount" label="Every" error={errors.billingCount}>
                <Select value={v.billingCount} onValueChange={(x) => set("billingCount", x)}>
                  <SelectTrigger id="billingCount" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 6, 12].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field id="billingInterval" label="Period" error={errors.billingInterval}>
                <Select value={v.billingInterval} onValueChange={(x) => set("billingInterval", x as typeof v.billingInterval)}>
                  <SelectTrigger id="billingInterval" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month">{Number(v.billingCount) > 1 ? "Months" : "Month"}</SelectItem>
                    <SelectItem value="week">{Number(v.billingCount) > 1 ? "Weeks" : "Week"}</SelectItem>
                    <SelectItem value="year">{Number(v.billingCount) > 1 ? "Years" : "Year"}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {unit?.rate && (
              <p className="text-xs text-muted-foreground">
                Asking rent for {unit.name}: {formatCents(unit.rate.amountCents)}
                {billingLabel(unit.rate.interval, unit.rate.intervalCount)}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {v.billingInterval !== "week" && (
                <Field id="dueDay" label="Rent due on" error={errors.dueDay}>
                  <Select value={v.dueDay} onValueChange={(x) => set("dueDay", x)}>
                    <SelectTrigger id="dueDay" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DUE_DAYS.map((d) => (
                        <SelectItem key={d.value} value={d.value}>
                          {d.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field id="billingStrategy" label="Billing" error={errors.billingStrategy}>
                <Select value={v.billingStrategy} onValueChange={(x) => set("billingStrategy", x)}>
                  <SelectTrigger id="billingStrategy" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BILLING_STRATEGIES.map((b) => (
                      <SelectItem key={b.value} value={b.value}>
                        {b.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-1">
                <Label htmlFor="prorate">Prorate partial periods</Label>
                <p className="text-xs text-muted-foreground">Charge only for the days lived in when the lease starts or ends mid-month.</p>
              </div>
              <Switch id="prorate" checked={v.prorate} onCheckedChange={(c) => set("prorate", c)} />
            </div>
          </section>

          <section className="space-y-4">
            <SectionTitle n={3}>Security deposit</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="deposit" label="Amount" optional error={errors.deposit}>
                <MoneyInput id="deposit" value={v.deposit} onChange={(x) => set("deposit", x)} invalid={!!errors.deposit} />
              </Field>
              <Field id="depositReceivedOn" label="Received on" optional error={errors.depositReceivedOn}>
                <DateInput id="depositReceivedOn" value={v.depositReceivedOn} onChange={(x) => set("depositReceivedOn", x)} />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <SectionTitle n={4}>Payment and notes</SectionTitle>
            <Field
              id="paymentLinkUrl"
              label="Payment link"
              optional
              error={errors.paymentLinkUrl}
              hint="Leave blank to use the shared Payment page (Admin → Payment page). Fill it in only if this lease is paid somewhere else."
            >
              <Input id="paymentLinkUrl" type="url" placeholder="https://" value={v.paymentLinkUrl} onChange={(e) => set("paymentLinkUrl", e.target.value)} />
            </Field>
            <Field id="notes" label="Notes" optional error={errors.notes}>
              <Textarea id="notes" rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
            </Field>
          </section>
        </>
      )}
    </FormSheet>
  );
}

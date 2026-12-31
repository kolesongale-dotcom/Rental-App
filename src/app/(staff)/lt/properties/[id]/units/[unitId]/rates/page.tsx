import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { billingLabel } from "@/lib/leases/schedule";
import { listUnitRates } from "@/server/portfolio";
import { NoAccess } from "@/components/shell/no-access";
import { EmptyState } from "@/components/shared/empty-state";
import { UnitFrame, loadUnitFrame } from "../frame";

export const metadata: Metadata = { title: "Unit rates" };

// Adapted from OpenKOS (Apache-2.0): unit Rates tab (asking-rent history).
export default async function UnitRatesPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "units.view")) return <NoAccess />;
  const { id, unitId } = await params;
  const data = await loadUnitFrame(ctx, id, unitId);
  const rates = await listUnitRates(ctx, id, unitId);
  const today = data.deps.today;
  return (
    <UnitFrame ctx={ctx} data={data} active="rates">
      {rates.length === 0 ? (
        <EmptyState message="No asking rent set yet. Use Asking Rent to set one; it pre-fills new leases." />
      ) : (
        <div className="stack-box overflow-x-auto rounded-xl border bg-card shadow-xs">
          <table role="table" className="stack-table w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Rent</th>
                <th className="px-4 py-2.5 font-medium">From</th>
                <th className="px-4 py-2.5 font-medium">To</th>
                <th className="px-4 py-2.5 font-medium">Note</th>
                <th className="px-4 py-2.5 font-medium" />
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rates.map((r) => {
                const current = r.effectiveFrom! <= today && (!r.effectiveTo || r.effectiveTo >= today);
                return (
                  <tr role="row" key={r.id} className="border-b last:border-0">
                    <td role="cell" data-main className="px-4 py-2.5 font-medium tabular-nums">
                      {formatCents(r.amountCents)}
                      <span className="font-normal text-muted-foreground">{billingLabel(r.interval, r.intervalCount)}</span>
                    </td>
                    <td role="cell" data-label="From" className="px-4 py-2.5 tabular-nums">{formatISODate(r.effectiveFrom)}</td>
                    <td role="cell" data-label="To" className="px-4 py-2.5 tabular-nums text-muted-foreground">{r.effectiveTo ? formatISODate(r.effectiveTo) : "Open"}</td>
                    <td role="cell" data-label="Note" className="px-4 py-2.5 text-muted-foreground">{r.note ?? ""}</td>
                    <td role="cell" className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                      {current ? "Current" : r.effectiveFrom! > today ? "Scheduled" : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </UnitFrame>
  );
}

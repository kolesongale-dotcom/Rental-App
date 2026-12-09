"use client";

import { CalendarDays } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatCents } from "@/lib/money";
import type { ISODate } from "@/lib/dates";

type Range = { startDate: ISODate; endDate: ISODate; totalCents: number; reserved: boolean };

const md = (d: ISODate) => `${Number(d.slice(5, 7))}/${d.slice(8)}`;

/**
 * "Pricing & availability" pop-up (D-085). Written from the unit's set prices and the calendar,
 * never typed by hand, so it can't go stale: each period shows its price or "Reserved".
 */
export function AvailabilityDialog({ ranges, nightlyCents, monthlyCents, changeover }: { ranges: Range[]; nightlyCents: number; monthlyCents: number | null; changeover: string | null }) {
  const byYear = new Map<string, Range[]>();
  for (const r of ranges) byYear.set(r.startDate.slice(0, 4), [...(byYear.get(r.startDate.slice(0, 4)) ?? []), r]);
  return (
    <Dialog>
      <DialogTrigger className="stay-button mt-4">
        <CalendarDays className="size-4" aria-hidden />
        Pricing &amp; availability
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pricing &amp; availability</DialogTitle>
          <DialogDescription>
            {changeover ? `Stays run ${changeover}. ` : ""}Prices are for the whole stay. Fees and taxes are added when you request.
          </DialogDescription>
        </DialogHeader>
        {ranges.length ? (
          [...byYear].map(([year, rows]) => (
            <section key={year}>
              <h3 className="text-sm font-bold">{year}</h3>
              <ul className="mt-1 space-y-0.5 text-sm">
                {rows.map((r) => (
                  <li key={r.startDate} className={r.reserved ? "text-[var(--stay-muted)]" : ""}>
                    {md(r.startDate)} – {md(r.endDate)} ~ {r.reserved ? "RESERVED" : <><span className="font-semibold">{formatCents(r.totalCents)}</span> – <span className="text-[var(--sr-ok-text)]">Available</span></>}
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="text-sm">No set periods yet.</p>
        )}
        {(nightlyCents > 0 || monthlyCents) && (
          <p className="border-t pt-3 text-sm">
            {nightlyCents > 0 && <>Other dates: {formatCents(nightlyCents)} a night. </>}
            {monthlyCents ? <>Stays of a month or more: {formatCents(monthlyCents)} a month.</> : null}
          </p>
        )}
        {!nightlyCents && <p className="text-sm text-[var(--stay-muted)]">Dates not listed here: price to be confirmed. You can still request them.</p>}
      </DialogContent>
    </Dialog>
  );
}

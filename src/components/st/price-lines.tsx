import { formatISODate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { bpsText } from "@/lib/stays/listing";
import type { Quote } from "@/lib/stays/pricing";

/** A stay's price as label/amount rows (staff and guest pages). Server- and client-safe. */
export function PriceLines({ quote, className }: { quote: Quote; className?: string }) {
  const rows: { label: string; hint?: string; cents: number; strong?: boolean; muted?: boolean }[] = [
    { label: `${quote.nightCount} night${quote.nightCount === 1 ? "" : "s"}`, hint: `${formatISODate(quote.checkIn)} – ${formatISODate(quote.checkOut)}`, cents: quote.lodgingCents + (quote.discount?.cents ?? 0) },
    ...(quote.discount ? [{ label: quote.discount.name, hint: bpsText(quote.discount.bps), cents: -quote.discount.cents }] : []),
    ...quote.fees.map((f) => ({ label: f.name, cents: f.cents })),
    ...quote.taxes.map((t) => ({ label: t.name, hint: bpsText(t.rateBps), cents: t.cents })),
    { label: "Total", cents: quote.totalCents, strong: true },
    ...quote.includedTaxes.map((t) => ({ label: `Includes ${t.name}`, cents: t.cents, muted: true })),
    ...(quote.depositCents > 0 ? [{ label: "Refundable security deposit (not in total)", cents: quote.depositCents, muted: true }] : []),
  ];
  return (
    <dl className={`divide-y rounded-lg border text-sm ${className ?? ""}`}>
      {rows.map((r) => (
        <div key={r.label} className={`flex items-baseline justify-between gap-3 px-3 py-2 ${r.strong ? "bg-muted/40 font-semibold" : ""} ${r.muted ? "text-muted-foreground" : ""}`}>
          <dt>
            {r.label}
            {r.hint && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.hint}</span>}
          </dt>
          <dd className="tabular-nums">{formatCents(r.cents)}</dd>
        </div>
      ))}
    </dl>
  );
}

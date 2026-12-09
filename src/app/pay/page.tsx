import type { Metadata } from "next";
import { ExternalLink, Wallet } from "lucide-react";
import { formatCents } from "@/lib/money";
import { publicPaymentPage } from "@/server/payment-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Make a payment" }, referrer: "no-referrer", robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 40) : undefined);

/**
 * D-086: the one Payment page for tenants and guests. Read-only: it lists the company's ways to
 * pay. The reference and amount in the link only label the page; nothing is looked up from them.
 */
export default async function PayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const p = await publicPaymentPage({ ref: one(sp.ref), amount: one(sp.amount) });
  return (
    <div className="stay-root flex flex-col border-t-4 border-[var(--sr-rule)]">
      <header className="bg-white shadow-sm">
        <div className="stay-shell flex min-h-14 items-center py-2">
          <p className="truncate text-xl font-semibold text-[var(--sr-title)]">{p?.name ?? "Payments"}</p>
        </div>
      </header>
      <main className="sr-panel mx-auto w-full max-w-[48rem] flex-1 pb-12 shadow-sm">
        <div className="stay-shell pt-6">
          <h1 className="stay-display stay-h1">Make a payment</h1>
          {p?.ref || p?.amountCents ? (
            <div className="stay-card mt-4 grid gap-1 p-4 sm:grid-cols-2">
              {p.amountCents ? <p><span className="text-sm text-[var(--stay-muted)]">Amount</span><br /><span className="text-2xl font-semibold tabular-nums">{formatCents(p.amountCents)}</span></p> : null}
              {p.ref ? <p><span className="text-sm text-[var(--stay-muted)]">Reference: put this in the payment note</span><br /><span className="font-mono text-xl font-semibold select-all">{p.ref}</span></p> : null}
            </div>
          ) : null}
          {p?.note && <p className="mt-4 whitespace-pre-line">{p.note}</p>}

          <h2 className="sr-bar mt-6">Payment methods</h2>
          {p?.options.length ? (
            <ul className="mt-3 grid gap-3">
              {p.options.map((o) => (
                <li key={o.id} className="stay-card p-4">
                  <h3 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="size-5 text-[var(--stay-muted)]" aria-hidden />{o.label}</h3>
                  {o.instructions && <p className="mt-1 whitespace-pre-line text-[var(--stay-ink-2)]">{o.instructions}</p>}
                  {o.url && (
                    <a href={o.url} target="_blank" rel="noopener noreferrer" className="stay-button mt-3">
                      Pay with {o.label} <ExternalLink className="size-4" aria-hidden /><span className="sr-only">(opens another site)</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3">Please contact us for how to pay.</p>
          )}

          <h2 className="sr-bar mt-6">After you pay</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li>Tenants: press <strong>I Made a Payment</strong> in your tenant portal so we can match it.</li>
            <li>Guests: send us a message from your trip page.</li>
            <li>Payments show once we&apos;ve recorded them, usually within a business day.</li>
          </ul>
          {(p?.phone || p?.email) && (
            <p className="mt-6 text-sm">
              Questions? {p.phone && <a className="sr-link" href={`tel:${p.phone.replace(/[^\d+]/g, "")}`}>{p.phone}</a>}
              {p.phone && p.email ? " · " : ""}
              {p.email && <a className="sr-link" href={`mailto:${p.email}`}>{p.email}</a>}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

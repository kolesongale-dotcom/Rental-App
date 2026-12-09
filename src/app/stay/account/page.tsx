import type { Metadata } from "next";
import Link from "next/link";
import { formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import type { ReservationStatusValue } from "@/lib/stays/reservation";
import { myTrips } from "@/server/stay/accounts";
import { AccountForm, SignOutButton } from "@/components/stay/guest-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My trips", robots: { index: false, follow: false } };

// D-085 step 5: optional guest accounts. Trip links keep working without one.
export default async function AccountPage() {
  const mine = await myTrips();
  if (!mine)
    return (
      <div className="stay-shell max-w-lg pt-8">
        <h1 className="stay-display stay-h1">My trips</h1>
        <p className="mt-2 text-[var(--stay-ink-2)]">Sign in to see the trips saved to your account. No account? Your request email and trip page have a private link that always works, and you can make an account from there.</p>
        <div className="stay-card mt-6 p-5"><AccountForm /></div>
        <p className="mt-4 text-sm text-[var(--stay-muted)]">Forgot your password? There&apos;s no reset email yet. Your trip links still work: <Link className="sr-link" href="/stay/trips">find a trip by its confirmation code</Link>, or call us.</p>
      </div>
    );
  return (
    <div className="stay-shell max-w-3xl pt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="stay-display stay-h1">My trips</h1>
          <p className="text-sm text-[var(--stay-muted)]">Signed in as {mine.email}</p>
        </div>
        <SignOutButton />
      </div>
      {mine.trips.length ? (
        <ul className="mt-6 grid gap-3">
          {mine.trips.map((t) => (
            <li key={t.code}>
              <Link href={t.path} className="stay-card flex flex-wrap items-center justify-between gap-3 p-4 hover:border-[var(--sr-booked)]">
                <span>
                  <span className="block text-[var(--sr-title)]">{t.title}</span>
                  <span className="text-sm text-[var(--stay-muted)]">{formatRange(t.checkIn, t.checkOut)} · <span className="font-mono">{t.code}</span></span>
                </span>
                <span className="text-right text-sm">
                  <span className="block font-semibold">{RESERVATION_STATUS_LABELS[t.status as ReservationStatusValue] ?? t.status}</span>
                  {formatCents(t.totalCents)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="stay-card mt-6 p-6 text-center">
          <p>No trips saved yet.</p>
          <Link href="/stay" className="stay-button mt-4">Find a place to stay</Link>
        </div>
      )}
    </div>
  );
}

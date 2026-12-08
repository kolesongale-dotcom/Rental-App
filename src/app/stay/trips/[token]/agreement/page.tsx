import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CircleCheck, FileText } from "lucide-react";
import { getTripAgreement } from "@/server/st/stay-ops";
import { SignAgreementForm } from "@/components/stay/guest-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rental agreement", referrer: "no-referrer", robots: { index: false, follow: false } };

const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// Adapted from Openfront Rental (MIT): read and sign the stay agreement.
export default async function TripAgreementPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await getTripAgreement(token);
  if (!v)
    return (
      <div className="stay-shell max-w-xl py-16 text-center">
        <h1 className="stay-display stay-h2">This trip link isn&apos;t valid</h1>
        <Link href="/stay/trips" className="stay-button mt-6">Find my trip</Link>
      </div>
    );
  const a = v.agreement;
  return (
    <div className="stay-shell max-w-3xl">
      <Link href={`/stay/trips/${token}`} className="mt-6 inline-flex items-center gap-1.5 text-sm text-[var(--stay-muted)] hover:text-[var(--stay-ink)]"><ArrowLeft className="size-4" aria-hidden />Back to your trip</Link>
      <h1 className="stay-display stay-h2 mt-4">Rental agreement</h1>
      {!a ? (
        <p className="mt-3 text-[var(--stay-ink-2)]">{v.reservation.status === "pending" ? "Your agreement is ready once the host accepts your request." : "There's no agreement to sign for this stay."}</p>
      ) : (
        <>
          {a.status === "signed" && (
            <div role="status" className="mt-4 flex gap-3 rounded-2xl bg-[var(--stay-ok-soft)] p-4">
              <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
              <p>Signed by <span className="font-semibold">{a.signerName}</span> on {when(a.signedAt!)}.</p>
            </div>
          )}
          {a.file && (
            <section className="stay-card mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6" aria-labelledby="doc-h">
              <FileText className="size-8 shrink-0 text-[var(--stay-muted)]" aria-hidden />
              <div className="min-w-0 flex-1">
                <h2 id="doc-h" className="font-semibold [overflow-wrap:anywhere]">{a.template?.name ?? "Rental agreement"}</h2>
                <p className="mt-0.5 text-sm text-[var(--stay-ink-2)]">The full terms. {a.status === "pending" ? "Please read it before you sign." : ""}</p>
              </div>
              <a href={`/stay/trips/${token}/agreement/file`} target="_blank" rel="noopener noreferrer" className="stay-button shrink-0">
                {a.file.mimeType === "application/pdf" ? "Open the agreement" : "Download the agreement"}
                <span className="sr-only"> ({a.file.mimeType === "application/pdf" ? "PDF" : "Word"}, opens in a new tab)</span>
              </a>
            </section>
          )}
          <article className="stay-card mt-6 p-5 sm:p-8" aria-label="Agreement text">
            <pre className="font-sans text-[0.95rem] leading-7 whitespace-pre-wrap text-[var(--stay-ink)] [overflow-wrap:anywhere]">{a.terms}</pre>
          </article>
          {v.canSign && (
            <section className="stay-card stay-card-raised mt-6 p-5 sm:p-6" aria-labelledby="sign-h">
              <h2 id="sign-h" className="text-lg font-semibold">Sign</h2>
              <p className="mt-1 text-sm text-[var(--stay-ink-2)]">Type your full name to sign. We record the time, your IP address and browser with your signature.</p>
              <div className="mt-4"><SignAgreementForm token={token} version={a.version} suggested={`${v.reservation.guest.firstName} ${v.reservation.guest.lastName}`} withDocument={!!a.file} /></div>
            </section>
          )}
          {a.status === "pending" && !v.canSign && <p className="mt-6 text-sm text-[var(--stay-muted)]">This stay can&apos;t be signed for now.</p>}
        </>
      )}
    </div>
  );
}

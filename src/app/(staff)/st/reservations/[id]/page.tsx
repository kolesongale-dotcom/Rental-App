import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, BedDouble, CalendarDays, CircleDollarSign, Copy, FileSignature, ListChecks, MessageSquare, Receipt, ShieldCheck, StickyNote, UserRound } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatISODate, formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/payments/allocate";
import { guestCountText, PAYMENT_STATE_LABELS, RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import { timeText } from "@/lib/stays/listing";
import { markRead } from "@/server/st/guests";
import { getReservation } from "@/server/st/reservations";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/shared/copy-button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AttentionList, Callout, DescriptionList, DetailGrid, FactGrid, LinkRows, Muted, PageBody, PageHeader, Pill, plural, Section, StatTiles, StatusBadge, toneText } from "@/components/st/ui";
import { AGREEMENT_STATUS_LABELS, DEPOSIT_STATUS_LABELS, TASK_STATUS_LABELS } from "@/lib/stays/ops";
import { AGREEMENT_TONE, DEPOSIT_TONE, TASK_TONE } from "@/components/st/ops-tones";
import { ReceiveDeposit, ReissueAgreement, SettleDeposit } from "@/components/st/ops-widgets";
import { KeepHold, NotesForm, RecordStayPayment, ReplyForm, ReservationActions, Thread, VoidStayPayment } from "@/components/st/reservation-widgets";

export const metadata: Metadata = { title: "Reservation" };

const when = (d: Date | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

// Adapted from Openfront Rental (MIT): reservation detail.
export default async function ReservationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.view")) return <NoAccess />;
  const { id } = await params;
  const r = await getReservation(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  if (r.conversationId && can(ctx, "messages.view")) await markRead(ctx, r.conversationId);
  const managePay = can(ctx, "st.payments.manage") && r.status !== "pending" && r.status !== "declined";
  const manage = can(ctx, "reservations.manage");
  const closed = r.status === "cancelled" || r.status === "declined";
  const live = r.status === "confirmed" || r.status === "in_stay";
  const releaseHint = !!(r.paymentDueAt && r.balanceCents > 0 && r.releaseUnpaidAt && r.paidCents === 0 && r.status === "confirmed");
  const current = r.agreements.find((a) => a.status !== "void");
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Reservations", href: "/st/reservations" }, { title: r.code }]} />
      <PageHeader
        back={{ href: "/st/reservations", label: "Reservations" }}
        title={r.guest.name}
        badges={<><StatusBadge status={r.status} label={RESERVATION_STATUS_LABELS[r.status]} /><StatusBadge status={r.paymentState} label={PAYMENT_STATE_LABELS[r.paymentState]} /></>}
        meta={
          <>
            <span className="font-mono">{r.code}</span>
            <span>{r.listing.title} · {r.property.name}</span>
            <span>{formatRange(r.checkIn, r.checkOut)}</span>
          </>
        }
        actions={<ReservationActions id={r.id} ops={r.ops} totalCents={r.totalCents} priceToConfirm={r.priceToConfirm} />}
      />
      <PageBody>
        {r.status === "pending" && <Callout tone="warning" title="Request to book">The nights are held until you accept or decline. The guest is emailed either way.</Callout>}
        {closed && <Callout title={r.status === "cancelled" ? "Cancelled" : "Declined"}>{[r.cancelReason, r.cancelledAt && `on ${when(r.cancelledAt)}`, r.cancelledBy && `by ${r.cancelledBy}`].filter(Boolean).join(" · ") || "The nights are open again."}{r.paidCents > 0 ? ` ${formatCents(r.paidCents)} was paid; refund it under your policy.` : ""}</Callout>}
        <StatTiles
          items={[
            { label: "Stay", value: plural(r.nights, "night"), hint: `${formatISODate(r.checkIn)} – ${formatISODate(r.checkOut)}`, icon: CalendarDays },
            { label: "Guests", value: r.adults + r.children, hint: guestCountText(r), icon: UserRound },
            { label: "Total", value: formatCents(r.totalCents), hint: r.depositCents ? `+ ${formatCents(r.depositCents)} deposit` : "no deposit", icon: Receipt },
            { label: "Still owed", value: formatCents(r.balanceCents), hint: r.paymentDueAt && r.balanceCents > 0 ? `due ${when(r.paymentDueAt)}${releaseHint ? `; released ${when(r.releaseUnpaidAt!)} if unpaid` : ""}` : PAYMENT_STATE_LABELS[r.paymentState], tone: r.balanceCents > 0 && !closed ? "warning" : "success", icon: CircleDollarSign },
          ]}
        />
        <DetailGrid
          main={
            <>
              <Section title="Stay" icon={BedDouble}>
                <FactGrid
                  items={[
                    { label: "Check-in", value: formatISODate(r.checkIn), hint: `from ${timeText(r.listing.checkInTime)}` },
                    { label: "Check-out", value: formatISODate(r.checkOut), hint: `by ${timeText(r.listing.checkOutTime)}` },
                    { label: "Guests", value: guestCountText(r), hint: `${r.adults} adult${r.adults === 1 ? "" : "s"}${r.children ? `, ${r.children} child${r.children === 1 ? "" : "ren"}` : ""}` },
                    { label: "Unit", value: <Link href={`/st/listings/${r.listing.id}`} className="hover:underline">{r.listing.title}</Link>, hint: `${r.property.name} · ${r.unit.name}` },
                    { label: "Booked", value: r.source === "direct" ? "Online by the guest" : `By ${r.createdBy ?? "staff"}`, hint: when(r.createdAt) },
                    { label: "Cancellation policy", value: r.policy?.name ?? <span className={toneText.warning}>None</span>, hint: r.policy?.summary },
                    ...(r.checkedInAt ? [{ label: "Checked in", value: when(r.checkedInAt) }] : []),
                    ...(r.checkedOutAt ? [{ label: "Checked out", value: when(r.checkedOutAt) }] : []),
                    ...(r.termsAcceptedAt ? [{ label: "Rules accepted", value: when(r.termsAcceptedAt) }] : []),
                  ]}
                />
                {r.guestNotes && (
                  <div className="mt-4 rounded-lg border bg-muted/30 p-3 text-sm">
                    <p className="text-xs font-medium text-muted-foreground">Guest&apos;s note</p>
                    <p className="mt-1 whitespace-pre-line">{r.guestNotes}</p>
                  </div>
                )}
              </Section>

              <Section title="Charges" icon={Receipt} description="Fixed when booked. Changes to rates don't affect this stay." flush>
                <dl className="divide-y text-sm">
                  {r.lines.map((l) => (
                    <div key={l.id} className="flex items-baseline justify-between gap-3 px-4 py-2">
                      <dt className={l.kind === "night" ? "text-muted-foreground" : undefined}>{l.description}</dt>
                      <dd className="tabular-nums">{formatCents(l.amountCents)}</dd>
                    </div>
                  ))}
                  <div className="flex items-baseline justify-between gap-3 bg-muted/40 px-4 py-2 font-semibold">
                    <dt>Total</dt>
                    <dd className="tabular-nums">{formatCents(r.totalCents)}</dd>
                  </div>
                  {r.depositCents > 0 && (
                    <div className="flex items-baseline justify-between gap-3 px-4 py-2 text-muted-foreground">
                      <dt>Refundable security deposit (not in total)</dt>
                      <dd className="tabular-nums">{formatCents(r.depositCents)}</dd>
                    </div>
                  )}
                </dl>
              </Section>

              <Section
                title="Payments"
                icon={CircleDollarSign}
                count={r.payments.length}
                description={r.paymentLinkUrl ? "The guest pays with your payment link; record what you receive." : "No payment link on this stay; record what you receive."}
                action={
                  managePay &&
                  r.balanceCents > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {releaseHint && <KeepHold reservationId={r.id} />}
                      <RecordStayPayment reservationId={r.id} owedCents={r.balanceCents} today={r.today} />
                    </div>
                  )
                }
                flush
              >
                {r.payments.length ? (
                  <ul className="divide-y">
                    {r.payments.map((p) => (
                      <li key={p.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${p.status === "void" ? "opacity-60" : ""}`}>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {formatCents(p.amountCents)} <Muted className="font-normal">· {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS]}{p.reference ? ` #${p.reference}` : ""}</Muted> {p.status === "void" && <Pill>Void</Pill>}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {p.number} · {formatISODate(p.receivedOn)}{p.recordedBy ? ` · by ${p.recordedBy}` : ""}{p.status === "void" && p.voidReason ? ` · voided: ${p.voidReason}` : ""}
                          </p>
                        </div>
                        {managePay && p.status === "received" && <VoidStayPayment paymentId={p.id} number={p.number} />}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-4 text-sm text-muted-foreground">No payments recorded.</p>
                )}
              </Section>

              <Section
                title="Agreement"
                icon={FileSignature}
                description={current?.status === "signed" ? undefined : live ? "The guest signs on their trip page by typing their name." : undefined}
                action={manage && live && current?.status !== "signed" && <ReissueAgreement reservationId={r.id} hasCurrent={!!current} />}
                flush
              >
                {r.agreements.length ? (
                  <LinkRows
                    items={r.agreements.map((a) => ({
                      id: a.id,
                      href: `/st/agreements/${a.id}`,
                      title: `Version ${a.version}`,
                      meta: (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <StatusBadge tone={AGREEMENT_TONE[a.status]} label={AGREEMENT_STATUS_LABELS[a.status]} />
                          {a.status === "signed" ? <span>by {a.signerName}, {when(a.signedAt)}</span> : a.status === "void" ? <span>{a.voidReason}</span> : <span>issued {when(a.createdAt)}</span>}
                        </span>
                      ),
                    }))}
                  />
                ) : (
                  <p className="px-4 py-4 text-sm text-muted-foreground">{r.status === "pending" ? "Made when the request is accepted." : "No agreement."}</p>
                )}
              </Section>

              {(r.deposit || r.depositCents > 0) && (
                <Section
                  title="Security deposit"
                  icon={ShieldCheck}
                  description="A record of the refundable deposit. The money is held outside the app."
                  action={
                    r.deposit && can(ctx, "st.payments.manage") ? (
                      r.deposit.status === "expected" ? <ReceiveDeposit reservationId={r.id} amountCents={r.deposit.amountCents} today={r.today} /> : r.deposit.status === "received" ? <SettleDeposit reservationId={r.id} amountCents={r.deposit.amountCents} today={r.today} /> : null
                    ) : null
                  }
                  flush
                >
                  {r.deposit ? (
                    <DescriptionList
                      items={[
                        { label: "Amount", value: formatCents(r.deposit.amountCents) },
                        { label: "Status", value: <StatusBadge tone={DEPOSIT_TONE[r.deposit.status]} label={DEPOSIT_STATUS_LABELS[r.deposit.status]} /> },
                        ...(r.deposit.receivedOn ? [{ label: "Received", value: `${formatISODate(r.deposit.receivedOn)}${r.deposit.method ? ` · ${PAYMENT_METHOD_LABELS[r.deposit.method as keyof typeof PAYMENT_METHOD_LABELS]}` : ""}${r.deposit.reference ? ` #${r.deposit.reference}` : ""}` }] : []),
                        ...(r.deposit.settledOn ? [{ label: r.deposit.status === "released" ? "Returned" : "Settled", value: formatISODate(r.deposit.settledOn) }] : []),
                        ...(r.deposit.keptCents > 0 ? [{ label: "Kept", value: `${formatCents(r.deposit.keptCents)}: ${r.deposit.keptReason ?? ""}` }, { label: "Returned", value: formatCents(r.deposit.amountCents - r.deposit.keptCents) }] : []),
                      ]}
                    />
                  ) : (
                    <p className="px-4 py-4 text-sm text-muted-foreground">{formatCents(r.depositCents)} is recorded when the stay is confirmed.</p>
                  )}
                </Section>
              )}

              {r.tasks && (
                <Section title="Tasks" icon={ListChecks} count={r.tasks.length} action={can(ctx, "tasks.manage") && <Button asChild size="sm" variant="ghost"><Link href={`/st/tasks/new?unit=${r.unit.id}`}>New task</Link></Button>} flush>
                  <LinkRows
                    empty={r.status === "pending" ? "The turnover clean is made when the request is accepted." : "No tasks."}
                    items={r.tasks.map((t) => ({
                      id: t.id,
                      href: `/st/tasks/${t.id}`,
                      title: t.title,
                      meta: (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <StatusBadge tone={TASK_TONE[t.status]} label={TASK_STATUS_LABELS[t.status]} />
                          <span>due {formatISODate(t.dueOn)}{t.dueTime ? ` by ${timeText(t.dueTime)}` : ""}</span>
                          {t.checklist.length > 0 && <span>{t.done}/{t.checklist.length} done</span>}
                          <span>{t.assignee?.name ?? "Not assigned"}</span>
                        </span>
                      ),
                    }))}
                  />
                </Section>
              )}

              {can(ctx, "messages.view") && r.conversationId && (
                <Section title="Messages" icon={MessageSquare} count={r.messages.length} description="Between you and the guest. They read and reply on their trip page." flush>
                  <Thread messages={r.messages} mine="from_host" />
                  {can(ctx, "messages.manage") && <ReplyForm conversationId={r.conversationId} />}
                </Section>
              )}
            </>
          }
          aside={
            <>
              {r.attention.length > 0 && (
                <Section title="Needs attention" icon={AlertTriangle} flush>
                  <AttentionList items={r.attention.map((a) => ({ id: a, title: a }))} />
                </Section>
              )}
              <Section title="Guest" icon={UserRound} action={can(ctx, "guests.view") && <Button asChild size="sm" variant="ghost"><Link href={`/st/guests/${r.guest.id}`}>Profile</Link></Button>} flush>
                <DescriptionList
                  items={[
                    { label: "Name", value: r.guest.name },
                    { label: "Email", value: <a href={`mailto:${r.guest.email}`} className="break-all hover:underline">{r.guest.email}</a> },
                    { label: "Phone", value: r.guest.phone ? <a href={`tel:${r.guest.phone.replace(/\D/g, "")}`} className="hover:underline">{r.guest.phone}</a> : "—" },
                  ]}
                />
              </Section>
              {!closed && (
                <Section title="Trip link" icon={Copy} description="The guest's private page: stay details, payment link and messages. Share it only with them." flush>
                  <div className="flex items-center gap-2 p-4">
                    <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{r.tripUrl}</code>
                    <CopyButton value={r.tripUrl} />
                  </div>
                </Section>
              )}
              {manage && (
                <Section title="Notes" icon={StickyNote} flush>
                  <NotesForm reservationId={r.id} initial={r.internalNotes ?? ""} />
                </Section>
              )}
            </>
          }
        />
      </PageBody>
    </>
  );
}

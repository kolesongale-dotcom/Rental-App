import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatRange } from "@/lib/dates";
import { guestCountText, RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import { getConversation } from "@/server/st/guests";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DescriptionList, DetailGrid, PageBody, PageHeader, Section, StatusBadge } from "@/components/st/ui";
import { ReplyForm, Thread } from "@/components/st/reservation-widgets";

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "messages.view")) return <NoAccess />;
  const { id } = await params;
  const c = await getConversation(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const r = c.reservation;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Messages", href: "/st/messages" }, { title: c.guest.name }]} />
      <PageHeader back={{ href: "/st/messages", label: "Messages" }} title={c.guest.name} meta={<span>{r.listing.title} · {formatRange(r.checkIn, r.checkOut)}</span>} />
      <PageBody>
        <DetailGrid
          main={
            <Section title="Conversation" icon={MessageSquare} count={c.messages.length} flush>
              <Thread messages={c.messages} mine="from_host" />
              {can(ctx, "messages.manage") && <ReplyForm conversationId={c.id} />}
            </Section>
          }
          aside={
            <Section title="Stay" action={can(ctx, "reservations.view") && <Button asChild size="sm" variant="ghost"><Link href={`/st/reservations/${r.id}`}>Reservation</Link></Button>} flush>
              <DescriptionList
                items={[
                  { label: "Status", value: <StatusBadge status={r.status} label={RESERVATION_STATUS_LABELS[r.status]} /> },
                  { label: "Code", value: <span className="font-mono">{r.confirmationCode}</span> },
                  { label: "Dates", value: formatRange(r.checkIn, r.checkOut) },
                  { label: "Guests", value: guestCountText(r) },
                  { label: "Email", value: <a className="break-all hover:underline" href={`mailto:${c.guest.email}`}>{c.guest.email}</a> },
                  { label: "Phone", value: c.guest.phone ?? "—" },
                ]}
              />
            </Section>
          }
        />
      </PageBody>
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BedDouble, StickyNote, UserRound } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatRange } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { RESERVATION_STATUS_LABELS } from "@/lib/stays/reservation";
import { getGuest } from "@/server/st/guests";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { DescriptionList, DetailGrid, LinkRows, PageBody, PageHeader, Section, StatusBadge } from "@/components/st/ui";
import { EditGuest } from "@/components/st/reservation-widgets";

export const metadata: Metadata = { title: "Guest" };

export default async function GuestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "guests.view")) return <NoAccess />;
  const { id } = await params;
  const g = await getGuest(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Guests", href: "/st/guests" }, { title: g.name }]} />
      <PageHeader back={{ href: "/st/guests", label: "Guests" }} title={g.name} meta={<span className="break-all">{g.email}</span>} actions={can(ctx, "guests.manage") && <EditGuest guest={g} />} />
      <PageBody>
        <DetailGrid
          main={
            <Section title="Stays" icon={BedDouble} count={g.stays.length} flush>
              <LinkRows
                empty="No stays you can see."
                items={g.stays.map((s) => ({
                  id: s.id,
                  href: can(ctx, "reservations.view") ? `/st/reservations/${s.id}` : undefined,
                  title: `${s.listing.title} · ${formatRange(s.checkIn, s.checkOut)}`,
                  meta: <span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={s.status} label={RESERVATION_STATUS_LABELS[s.status]} /><span className="font-mono">{s.confirmationCode}</span><span>{formatCents(s.totalCents)}</span></span>,
                }))}
              />
            </Section>
          }
          aside={
            <>
              <Section title="Contact" icon={UserRound} flush>
                <DescriptionList
                  items={[
                    { label: "Email", value: <a className="break-all hover:underline" href={`mailto:${g.email}`}>{g.email}</a> },
                    { label: "Phone", value: g.phone ? <a className="hover:underline" href={`tel:${g.phone.replace(/\D/g, "")}`}>{g.phone}</a> : "—" },
                    { label: "First booked", value: g.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York" }) },
                  ]}
                />
              </Section>
              <Section title="Notes" icon={StickyNote}>
                <p className="text-sm whitespace-pre-line text-muted-foreground">{g.notes || "No notes."}</p>
              </Section>
            </>
          }
        />
      </PageBody>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { selectedPropertyId } from "@/lib/property-filter";
import { formatRange } from "@/lib/dates";
import { conversationTable } from "@/server/st/guests";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { ListSection } from "@/components/st/list";
import { EmptyState, PageBody, PageHeader } from "@/components/st/ui";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Messages" };
const BASE = "/st/messages";
const stamp = (d: Date) => new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Adapted from Openfront Rental (MIT): inbox.
export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "messages.view")) return <NoAccess />;
  const sp = await searchParams;
  const propertyId = await selectedPropertyId(ctx, typeof sp.property === "string" ? sp.property : null);
  const t = await conversationTable(ctx, sp, propertyId);
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Messages" }]} />
      <PageHeader title="Messages" description="Conversations with guests, one per stay. Guests write from their trip page and get an email when you reply." />
      <PageBody>
        <ListSection
          base={BASE}
          view={t.view}
          q={t.q}
          placeholder="Search guest, code or message"
          noun={{ one: "conversation", many: "conversations" }}
          total={t.total}
          visible={t.matching}
          page={t.page}
          tabs={[
            { id: "all", label: "All", count: t.counts.all },
            { id: "unread", label: "Unread", count: t.counts.unread, tone: "warning" },
          ]}
          empty={<EmptyState icon={MessageSquare} title="No messages" description="When a guest writes from their trip page, the conversation shows up here." />}
        >
          <ul className="divide-y">
            {t.page.rows.map((c) => (
              <li key={c.id}>
                <Link href={`${BASE}/${c.id}`} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", c.unread ? "bg-sky-600" : "bg-transparent")} aria-label={c.unread ? "Unread" : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className={cn("truncate text-sm", c.unread && "font-semibold")}>{c.guest}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{stamp(c.lastMessageAt)}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.reservation.listing.title} · {formatRange(c.reservation.checkIn, c.reservation.checkOut)} · <span className="font-mono">{c.reservation.confirmationCode}</span></span>
                    {c.last && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{c.last.direction === "from_host" ? "You: " : ""}{c.last.body}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </ListSection>
      </PageBody>
    </>
  );
}

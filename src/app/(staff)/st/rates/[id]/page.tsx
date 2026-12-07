import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CalendarDays, CircleDollarSign, Home, KeyRound, Pencil } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatCents } from "@/lib/money";
import { bpsText, stayLengthText } from "@/lib/stays/listing";
import { getRatePlan } from "@/server/st/rates";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AttentionList, DescriptionList, DetailGrid, PageBody, PageHeader, Pill, Section, StatTiles, StatusBadge, type AttentionItem } from "@/components/st/ui";
import { PlanActions, SeasonsPanel } from "@/components/st/rate-widgets";

export const metadata: Metadata = { title: "Rate plan" };

// Adapted from Openfront Rental (MIT): rate plan detail.
export default async function RatePlanPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "rates.view")) return <NoAccess />;
  const { id } = await params;
  const p = await getRatePlan(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const manage = can(ctx, "rates.manage") && p.listing.status !== "archived";
  const minStay = p.minStay ?? p.listing.minStay;
  const maxStay = p.maxStay ?? p.listing.maxStay;
  const upcoming = p.seasons.filter((s) => !s.past && s.isActive);
  const policy = p.cancellationPolicy?.name ?? p.listing.cancellationPolicy?.name ?? null;
  const gaps: AttentionItem[] = [
    p.status === "inactive" && { id: "off", title: "This plan is off", detail: "It doesn't price any stay." },
    p.baseNightlyCents <= 0 && { id: "rate", title: "No nightly rate", detail: "Set a nightly rate above $0.", tone: "danger" as const },
    !policy && { id: "policy", title: "No cancellation policy", detail: "Pick one on the plan or its listing." },
  ].filter(Boolean) as AttentionItem[];
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Rates", href: "/st/rates" }, { title: p.name }]} />
      <PageHeader
        back={{ href: "/st/rates", label: "Rates" }}
        title={p.name}
        badges={<><StatusBadge status={p.status} />{p.isDefault && <Pill tone="info">Default</Pill>}</>}
        meta={<Link href={`/st/listings/${p.listing.id}`} className="inline-flex items-center gap-1.5 hover:underline"><Home className="size-4 opacity-70" aria-hidden />{p.listing.title} · {p.listing.property.name}</Link>}
        actions={
          manage && (
            <>
              <Button asChild size="sm" variant="outline"><Link href={`/st/rates/${p.id}/edit`}><Pencil aria-hidden /> Edit</Link></Button>
              <PlanActions id={p.id} status={p.status} isDefault={p.isDefault} />
            </>
          )
        }
      />
      <PageBody>
        <StatTiles
          items={[
            { label: "Nightly rate", value: p.baseNightlyCents > 0 ? formatCents(p.baseNightlyCents) : "Not set", tone: p.baseNightlyCents > 0 ? undefined : "danger", icon: CircleDollarSign },
            { label: "Stay length", value: stayLengthText(minStay, maxStay), hint: p.minStay == null && p.maxStay == null ? "from the listing" : undefined, icon: KeyRound },
            { label: "Upcoming seasons", value: upcoming.length, hint: `${p.seasons.length} in all`, icon: CalendarDays },
            { label: "Health", value: gaps.length ? `${gaps.length} issue${gaps.length === 1 ? "" : "s"}` : "Healthy", tone: gaps.length ? "warning" : "success", icon: AlertTriangle },
          ]}
        />
        <DetailGrid
          main={<SeasonsPanel planId={p.id} baseNightlyCents={p.baseNightlyCents} seasons={p.seasons} canManage={manage} today={p.today} />}
          aside={
            <>
              {gaps.length > 0 && <Section title="Needs attention" icon={AlertTriangle} flush><AttentionList items={gaps} /></Section>}
              <Section title="Plan rules" flush>
                <DescriptionList
                  items={[
                    { label: "Nightly", value: formatCents(p.baseNightlyCents) },
                    { label: "Stay length", value: stayLengthText(minStay, maxStay) },
                    { label: "Weekly discount", value: p.weeklyDiscountBps ? bpsText(p.weeklyDiscountBps) : "None", hint: "7+ nights" },
                    { label: "Monthly discount", value: p.monthlyDiscountBps ? bpsText(p.monthlyDiscountBps) : "None", hint: "28+ nights" },
                    { label: "Cancellation", value: policy ?? "Not set", hint: p.cancellationPolicy ? p.cancellationPolicy.summary : policy ? "from the listing" : undefined },
                  ]}
                />
              </Section>
            </>
          }
        />
      </PageBody>
    </>
  );
}

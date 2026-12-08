import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSignature, Fingerprint, History, FileText } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { NotFoundError } from "@/lib/permissions/context";
import { formatRange, fromDb } from "@/lib/dates";
import { AGREEMENT_STATUS_LABELS } from "@/lib/stays/ops";
import { getAgreement } from "@/server/st/stay-ops";
import { Button } from "@/components/ui/button";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AGREEMENT_TONE } from "@/components/st/ops-tones";
import { Callout, DescriptionList, DetailGrid, LinkRows, PageBody, PageHeader, Section, StatusBadge } from "@/components/st/ui";

export const metadata: Metadata = { title: "Agreement" };
const when = (d: Date | null) => (d ? new Date(d).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "—");

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  if (!can(ctx, "reservations.view")) return <NoAccess />;
  const { id } = await params;
  const a = await getAgreement(ctx, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const r = a.reservation;
  const guest = `${r.guest.firstName} ${r.guest.lastName}`;
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Agreements", href: "/st/agreements" }, { title: r.confirmationCode }]} />
      <PageHeader
        back={{ href: "/st/agreements", label: "Agreements" }}
        title={`Agreement for ${guest}`}
        badges={<StatusBadge tone={AGREEMENT_TONE[a.status]} label={AGREEMENT_STATUS_LABELS[a.status]} />}
        meta={<><span className="font-mono">{r.confirmationCode}</span><span>Version {a.version}</span><span>{r.listing.title} · {formatRange(fromDb(r.checkIn), fromDb(r.checkOut))}</span></>}
        actions={<Button asChild size="sm" variant="outline"><Link href={`/st/reservations/${r.id}`}>Reservation</Link></Button>}
      />
      <PageBody>
        {!a.hashOk && <Callout tone="danger" title="The text doesn&apos;t match its fingerprint">This agreement&apos;s stored text or document has changed since it was issued. Report this.</Callout>}
        {a.status === "void" && <Callout title="Void">{[a.voidReason, a.voidedAt && when(a.voidedAt), a.voidedBy && `by ${a.voidedBy}`].filter(Boolean).join(" · ")}</Callout>}
        <DetailGrid
          main={
            <Section title="Text" icon={FileSignature} description="Exactly as issued. It can't be edited; re-issue for new wording.">
              <pre className="font-sans text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">{a.terms}</pre>
            </Section>
          }
          aside={
            <>
              {a.file && (
                <Section title="Agreement document" icon={FileText} description="Attached when this version was issued.">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{a.template?.name ?? a.file.originalName}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">{a.file.originalName} · <span className="font-mono">{a.file.sha256.slice(0, 16)}…</span></p>
                  <Button asChild size="sm" variant="outline" className="mt-3"><a href={`/api/files/${a.file.id}`} target="_blank" rel="noopener noreferrer">Open document</a></Button>
                </Section>
              )}
              <Section title="Signature" icon={Fingerprint} flush>
                <DescriptionList
                  items={
                    a.status === "signed"
                      ? [
                          { label: "Signed by", value: a.signerName },
                          { label: "When", value: when(a.signedAt) },
                          { label: "IP address", value: <span className="font-mono text-xs">{a.signerIp ?? "—"}</span> },
                          { label: "Browser", value: <span className="text-xs break-all">{a.signerUserAgent ?? "—"}</span> },
                          { label: "Text fingerprint", value: <span className="font-mono text-xs break-all">{a.termsHash.slice(0, 16)}…</span> },
                        ]
                      : [
                          { label: "Status", value: AGREEMENT_STATUS_LABELS[a.status] },
                          { label: "Issued", value: `${when(a.createdAt)}${a.createdBy ? ` by ${a.createdBy}` : ""}` },
                          { label: "Guest email", value: <span className="break-all">{r.guest.email}</span> },
                        ]
                  }
                />
              </Section>
              {a.versions.length > 1 && (
                <Section title="Versions" icon={History} flush>
                  <LinkRows items={a.versions.map((v) => ({ id: v.id, href: v.id === a.id ? undefined : `/st/agreements/${v.id}`, title: `Version ${v.version}${v.id === a.id ? " (this one)" : ""}`, meta: AGREEMENT_STATUS_LABELS[v.status] }))} />
                </Section>
              )}
            </>
          }
        />
      </PageBody>
    </>
  );
}

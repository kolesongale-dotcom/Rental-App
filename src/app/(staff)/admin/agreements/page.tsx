import type { Metadata } from "next";
import { FileSignature, FileText, Home } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { agreementSettings } from "@/server/agreements";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { EmptyRow, PageBody, PageHeader, Section } from "@/components/st/ui";
import { PropertyChoice, TemplateList, UploadAgreement } from "./agreements-client";

export const metadata: Metadata = { title: "Agreements" };

// D-072: the owner's own agreement files, per kind and per property.
export default async function AgreementsAdminPage() {
  const ctx = await requireStaff();
  if (!can(ctx, "settings.manage") || !ctx.propertyScope.all) return <NoAccess />;
  const s = await agreementSettings(ctx);
  const of = (kind: "long_term" | "short_term") => s.templates.filter((t) => t.kind === kind);
  const th = "px-4 py-2 text-left text-xs font-medium text-muted-foreground";
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Agreements", href: "/admin/agreements" }]} />
      <PageHeader
        title="Agreements"
        description="Attached automatically when a lease starts or a stay is confirmed."
      />
      <PageBody>
        <Section title="Long-term leases" icon={FileText} description="Shared with the tenant in their portal." action={<UploadAgreement kind="long_term" />} flush>
          <TemplateList templates={of("long_term")} kind="long_term" />
        </Section>
        <Section title="Short-term stays" icon={FileSignature} description="The guest reads and signs it on their trip page." action={<UploadAgreement kind="short_term" />} flush>
          <TemplateList templates={of("short_term")} kind="short_term" />
        </Section>
        <Section title="By property" icon={Home} description="Pick a different agreement for a property, e.g. one in another state." flush>
          {s.properties.length ? (
            <div className="stack-box overflow-x-auto">
              <table role="table" className="stack-table w-full">
                <thead className="border-b">
                  <tr>
                    <th className={th}>Property</th>
                    <th className={th}>Long-term agreement</th>
                    <th className={th}>Short-term agreement</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="@min-[56.5rem]/list:divide-y">
                  {s.properties.map((p) => (
                    <tr role="row" key={p.id}>
                      <td role="cell" data-main className="px-4 py-2.5 text-sm">
                        {p.name}
                        <span className="block text-xs text-muted-foreground">{p.state}</span>
                      </td>
                      <td role="cell" data-label="Long-term" className="px-4 py-2.5">
                        {p.hasLongTerm ? <PropertyChoice propertyId={p.id} propertyName={p.name} kind="long_term" value={p.ltAgreementId} templates={s.templates} /> : <span className="text-xs text-muted-foreground">No long-term units</span>}
                      </td>
                      <td role="cell" data-label="Short-term" className="px-4 py-2.5">
                        {p.hasShortTerm ? <PropertyChoice propertyId={p.id} propertyName={p.name} kind="short_term" value={p.stAgreementId} templates={s.templates} /> : <span className="text-xs text-muted-foreground">No short-term units</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyRow>No properties yet.</EmptyRow>
          )}
        </Section>
      </PageBody>
    </>
  );
}

import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { getAgreementTerms } from "@/server/st/stay-ops";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { AgreementTermsForm } from "@/components/st/ops-widgets";
import { PageBody, PageHeader } from "@/components/st/ui";

export const metadata: Metadata = { title: "Agreement wording" };

export default async function AgreementTermsPage() {
  const ctx = await requireStaff();
  if (!can(ctx, "listings.manage") || ctx.propertyScope.all !== true) return <NoAccess />;
  const t = await getAgreementTerms(ctx);
  return (
    <>
      <ModuleHeader variant="st" crumbs={[{ title: "Dashboard", href: "/st" }, { title: "Agreements", href: "/st/agreements" }, { title: "Wording" }]} />
      <PageHeader back={{ href: "/st/agreements", label: "Agreements" }} title="Agreement wording" description="The terms every new rental agreement starts with." />
      <PageBody>
        <AgreementTermsForm initial={t.text} isDefault={t.isDefault} />
      </PageBody>
    </>
  );
}

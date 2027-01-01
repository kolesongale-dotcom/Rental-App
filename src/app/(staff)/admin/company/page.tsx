import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { getCompanyDetails } from "@/server/company-details";
import { US_STATES } from "@/server/portfolio";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/st/ui";
import { Button } from "@/components/ui/button";
import { CompanyForm } from "./company-form";

export const metadata: Metadata = { title: "Company" };

/** Name and contact details tenants and guests see (D-091). */
export default async function CompanyPage() {
  const ctx = await requireStaff();
  if (!can(ctx, "settings.manage")) return <NoAccess />;
  const company = await getCompanyDetails(ctx);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Company", href: "/admin/company" }]} />
      <PageHeader
        title="Company"
        description="Your name and how tenants and guests can reach you."
        actions={
          <Button size="sm" variant="outline" asChild>
            <Link href="/welcome" target="_blank">See the landing page <ExternalLink aria-hidden /></Link>
          </Button>
        }
      />
      <PageBody>
        <CompanyForm company={company} states={[...US_STATES]} />
      </PageBody>
    </>
  );
}

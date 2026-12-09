import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, StickyNote } from "lucide-react";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/permissions/authorize";
import { getPaymentPage } from "@/server/payment-page";
import { ModuleHeader } from "@/components/shell/page-header";
import { NoAccess } from "@/components/shell/no-access";
import { Button } from "@/components/ui/button";
import { PageBody, PageHeader, Section } from "@/components/st/ui";
import { NoteForm, OptionsPanel, PaymentHelpButton } from "./payment-client";

export const metadata: Metadata = { title: "Payment page" };

// D-086: the one Payment page for tenants and guests (D-085 step 6).
export default async function PaymentPageAdmin() {
  const ctx = await requireStaff();
  if (!can(ctx, "settings.manage")) return <NoAccess />;
  const p = await getPaymentPage(ctx);
  return (
    <>
      <ModuleHeader crumbs={[{ title: "Payment page", href: "/admin/payment-page" }]} />
      <PageHeader
        title="Payment page"
        description="How tenants and guests pay you. They all see the same page."
        actions={
          <>
            <PaymentHelpButton />
            <Button size="sm" variant="outline" asChild>
              <Link href="/pay" target="_blank">Open the page <ExternalLink aria-hidden /></Link>
            </Button>
          </>
        }
      />
      <PageBody>
        <OptionsPanel options={p.options} />
        <Section title="Note" icon={StickyNote} flush>
          <NoteForm note={p.note} />
        </Section>
      </PageBody>
    </>
  );
}

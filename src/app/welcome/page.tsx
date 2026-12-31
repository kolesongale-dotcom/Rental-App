import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, KeyRound, type LucideIcon } from "lucide-react";
import { connection } from "next/server";
import { AppLogo } from "@/components/app/app-logo";
import { TextLink } from "@/components/shared/text-link";
import { siteCompany } from "@/server/stay/site";

export const metadata: Metadata = { title: { absolute: "Welcome · Rentals" } };

const CHOICES: { href: string; title: string; description: string; icon: LucideIcon }[] = [
  { href: "/login", title: "Sign in as Staff", description: "Manage properties, leases, stays and payments.", icon: BriefcaseBusiness },
  { href: "/portal/login", title: "Sign in as Tenant", description: "Pay rent, see your lease and request repairs.", icon: KeyRound },
];

/** The front door (D-090). Signed-out visitors to "/" see this; src/proxy.ts sends them here. */
export default async function WelcomePage() {
  await connection();
  const c = await siteCompany();
  return (
    <div className="flex min-h-svh flex-col bg-zinc-50 px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] font-[family-name:var(--font-geist-sans)] dark:bg-background">
      <main id="main" className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-12">
        <AppLogo />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Welcome to {c?.name ?? "Rentals"}</h1>
        <p className="mt-2 text-muted-foreground">Choose how you&apos;d like to sign in.</p>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2">
          {CHOICES.map(({ href, title, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="group flex h-full items-center gap-4 rounded-xl border bg-card p-5 shadow-xs transition-colors outline-none hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring sm:flex-col sm:items-start sm:p-6"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-foreground text-background">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{title}</span>
                  <span className="mt-1 block text-sm text-pretty text-muted-foreground">{description}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground sm:hidden" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-muted-foreground">
          Booking a short stay?{" "}
          <TextLink href="/stay" className="tap">
            See our rentals
          </TextLink>
        </p>
      </main>
      {(c?.phone || c?.email) && (
        <footer className="mx-auto flex w-full max-w-2xl flex-wrap gap-x-6 gap-y-4 border-t py-6 text-sm text-muted-foreground">
          <span>Need help?</span>
          {c.phone && (
            <a className="tap text-foreground underline-offset-4 hover:underline" href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>
              {c.phone}
            </a>
          )}
          {c.email && (
            <a className="tap text-foreground underline-offset-4 hover:underline" href={`mailto:${c.email}`}>
              {c.email}
            </a>
          )}
        </footer>
      )}
    </div>
  );
}

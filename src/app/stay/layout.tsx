import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Fraunces } from "next/font/google";
import { siteCompany } from "@/server/stay/site";

const display = Fraunces({ subsets: ["latin"], axes: ["SOFT", "opsz"], variable: "--font-stay-display" });

/** The company is read on each request, never at build time: there is no database while the image is built. */
async function company() {
  await connection();
  return siteCompany();
}

export async function generateMetadata(): Promise<Metadata> {
  const c = await company();
  const name = c?.guestSiteName || c?.name || "Stays";
  // absolute: the staff app's "· Rentals" suffix never shows on the guest site.
  return { title: { absolute: name, template: `%s · ${name}` } };
}

// Adapted from Openfront Rental (MIT): storefront shell, neutral per D-026.
export default async function StayLayout({ children }: { children: ReactNode }) {
  const c = await company();
  const name = c?.guestSiteName || c?.name || "Stays";
  return (
    <div className={`stay-root ${display.variable} flex flex-col`}>
      <a href="#stay-main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-[var(--stay-surface)] focus:px-4 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-[var(--stay-line)] bg-[color-mix(in_oklab,var(--stay-paper)_88%,transparent)] backdrop-blur">
        <div className="stay-shell flex h-[4.25rem] items-center justify-between gap-4">
          <Link href="/stay" className="stay-display truncate text-2xl">{name}</Link>
          <nav aria-label="Site">
            <Link href="/stay/trips" className="rounded-full px-3 py-2 text-sm font-medium text-[var(--stay-ink-2)] hover:bg-[var(--stay-paper-2)]">Find my trip</Link>
          </nav>
        </div>
      </header>
      <main id="stay-main" className="flex-1">{children}</main>
      <footer className="mt-16 border-t border-[var(--stay-line)]">
        <div className="stay-shell flex flex-col gap-1 py-8 text-sm text-[var(--stay-muted)] sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} {name}</span>
          {(c?.phone || c?.email) && (
            <span className="flex flex-wrap gap-x-4">
              {c.phone && <a className="hover:underline" href={`tel:${c.phone.replace(/\D/g, "")}`}>{c.phone}</a>}
              {c.email && <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a>}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}

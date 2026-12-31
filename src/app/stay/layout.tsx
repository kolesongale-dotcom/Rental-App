import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { siteCompany } from "@/server/stay/site";
import { StayBottomBar } from "@/components/stay/bottom-bar";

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

// Adapted from Openfront Rental (MIT): storefront shell. Look per D-085 (the owner's Shore Rentals page).
export default async function StayLayout({ children }: { children: ReactNode }) {
  const c = await company();
  const name = c?.guestSiteName || c?.name || "Stays";
  return (
    <div className="stay-root flex flex-col border-t-4 pb-(--bottombar-h) border-[var(--sr-rule)]">
      <a href="#stay-main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
      <header className="bg-white shadow-sm">
        <div className="stay-shell flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
          <Link href="/stay" className="inline-flex min-h-11 items-center truncate text-xl font-semibold text-[var(--sr-title)]">{name}</Link>
          <nav aria-label="Site" className="hidden flex-wrap gap-1 lg:flex">
            <Link href="/stay" className="sr-nav-button">Home</Link>
            <Link href="/stay#units" className="sr-nav-button">Rentals</Link>
            <Link href="/stay/account" className="sr-nav-button">My trips</Link>
          </nav>
        </div>
      </header>
      <main id="stay-main" className="sr-panel mx-auto w-full max-w-[76rem] flex-1 pb-12 shadow-sm">{children}</main>
      <footer className="border-t border-[var(--stay-line)] bg-white">
        <div className="stay-shell flex flex-col gap-1 py-6 text-sm text-[var(--stay-muted)] sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} {name}</span>
          {(c?.phone || c?.email) && (
            <span className="flex flex-wrap gap-x-4">
              {c.phone && <a className="sr-link tap" href={`tel:${c.phone.replace(/[^+\d]/g, "")}`}>{c.phone}</a>}
              {c.email && <a className="sr-link tap" href={`mailto:${c.email}`}>{c.email}</a>}
            </span>
          )}
        </div>
      </footer>
      <StayBottomBar phone={c?.phone ?? null} email={c?.email ?? null} />
    </div>
  );
}

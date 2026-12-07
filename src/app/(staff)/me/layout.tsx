import type { ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { MeNav } from "./me-nav";

export default async function MeLayout({ children }: { children: ReactNode }) {
  await requireStaff();
  return (
    <main id="main" className="theme-lt flex-1 bg-background">
      <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-6 lg:py-8">
        <div className="mb-6 space-y-0.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your account</h1>
          <p className="text-sm text-muted-foreground">Manage your profile, password and appearance</p>
        </div>
        <div className="flex flex-col gap-8 lg:flex-row lg:gap-12">
          <MeNav />
          <section className="max-w-xl flex-1 space-y-12">{children}</section>
        </div>
      </div>
    </main>
  );
}

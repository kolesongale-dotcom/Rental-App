import Link from "next/link";
import type { ReactNode } from "react";
import { AppLogo } from "@/components/app/app-logo";

// Adapted from OpenKOS (Apache-2.0): simple centered auth layout.
export function AuthLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 md:p-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col items-center gap-4">
            <Link href="/welcome" className="flex flex-col items-center gap-2 font-medium">
              <AppLogo />
            </Link>
            <div className="space-y-2 text-center">
              <h1 className="text-xl font-medium">{title}</h1>
              <p className="text-center text-sm text-muted-foreground">{description}</p>
            </div>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

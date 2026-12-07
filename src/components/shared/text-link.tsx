import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Adapted from OpenKOS (Apache-2.0).
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "text-foreground underline decoration-neutral-300 underline-offset-4 transition-colors duration-300 ease-out hover:decoration-current! dark:decoration-neutral-500",
        className,
      )}
      {...props}
    />
  );
}

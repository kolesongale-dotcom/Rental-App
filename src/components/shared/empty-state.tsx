import type { ReactNode } from "react";
import { PackageOpen } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

// Adapted from OpenKOS (Apache-2.0).
export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 py-16">
        <PackageOpen className="size-12 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">{message}</p>
        {action}
      </CardContent>
    </Card>
  );
}

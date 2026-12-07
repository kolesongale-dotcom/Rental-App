import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export function NoAccess({ message = "Your role doesn't include this page." }: { message?: string }) {
  return (
    <div id="main" className="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
      <ShieldOff className="size-10 text-muted-foreground" aria-hidden />
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">No access</h1>
        <p className="text-sm text-muted-foreground">{message} Ask an owner or admin if you need it.</p>
      </div>
      <Button asChild variant="outline">
        <Link href="/">Back to home</Link>
      </Button>
    </div>
  );
}

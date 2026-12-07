"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyButton({ value, label = "Copy", withText }: { value: string; label?: string; withText?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.success("Copied.");
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error("Could not copy. Select the text and copy it instead.");
    }
  };
  const Icon = done ? Check : Copy;
  return withText ? (
    <Button type="button" variant="outline" onClick={copy}>
      <Icon className="size-4" /> {label}
    </Button>
  ) : (
    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={label} onClick={copy}>
      <Icon className="size-3.5" />
    </Button>
  );
}

"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { InputError } from "@/components/shared/input-error";
import type { FormState } from "@/server/validation";

/**
 * Run a server action from a sheet or dialog: shows field errors under the
 * inputs, a toast for the result, refreshes the page data on success.
 */
/** `quiet`: no toasts; the form shows its own feedback (guest site). */
export function useSubmit(onOk?: (r: FormState) => void, { quiet = false }: { quiet?: boolean } = {}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = (call: () => Promise<FormState>) =>
    start(async () => {
      const r = await call();
      if (r.ok) {
        setErrors({});
        if (!quiet) {
          if (r.warn) toast.warning(r.message, { duration: 12_000 });
          else toast.success(r.message ?? "Saved.");
        }
        onOk?.(r);
        router.refresh();
      } else {
        const errs = r.errors ?? {};
        setErrors(errs);
        const fieldKeys = Object.keys(errs).filter((k) => k !== "form");
        if (quiet) {
          if (!fieldKeys.length && !errs.form) setErrors({ form: r.message ?? "Something went wrong. Please try again." });
        } else if (errs.form) toast.error(errs.form);
        else if (!fieldKeys.length) toast.error(r.message ?? "Something went wrong.");
        // Move focus to the first field with an error.
        const first = fieldKeys[0];
        if (first) requestAnimationFrame(() => document.getElementById(first.replace(/\./g, "-"))?.focus());
      }
    });
  return { submit, pending, errors, setErrors };
}

export function Field({
  id,
  label,
  error,
  hint,
  optional,
  children,
  className,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid gap-2 ${className ?? ""}`}>
      <Label htmlFor={id}>
        {label}
        {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      <InputError message={error} />
    </div>
  );
}

/** Dollar amount input: text with a "$" prefix and the decimal keypad on phones. Value is the typed string ("1,500.00"). */
export function MoneyInput({ id, value, onChange, invalid, placeholder = "0.00" }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">$</span>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        className="pl-7 tabular-nums"
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function DateInput({ id, value, onChange, invalid, min, max }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; min?: string; max?: string }) {
  return <Input id={id} type="date" value={value} min={min} max={max} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} />;
}

export function SectionTitle({ n, children }: { n?: number; children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold">
      {n !== undefined && <span className="flex size-5 items-center justify-center rounded-full bg-muted text-xs tabular-nums">{n}</span>}
      {children}
    </h3>
  );
}

/** Right-side sheet with a scrolling form and a pinned Cancel / Save footer (OpenKOS form sheets). */
export function FormSheet({
  open,
  onOpenChange,
  title,
  description,
  pending,
  submitLabel = "Save",
  onSubmit,
  formError,
  wide,
  children,
  destructive,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  pending: boolean;
  submitLabel?: string;
  onSubmit: () => void;
  formError?: string;
  wide?: boolean;
  destructive?: boolean;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <SheetContent className={wide ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <form
          noValidate
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pt-2 pb-6">
            <InputError message={formError} />
            {children}
          </div>
          <div className="flex items-center justify-end gap-3 border-t px-4 py-3 max-sm:*:flex-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
              {pending && <Spinner />}
              {submitLabel}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

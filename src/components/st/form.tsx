"use client";

/*
 * Short-Term form controls, adapted from Openfront Rental's FormControls (MIT): small
 * labels with "· optional", hints under the field, native selects (good on phones) and
 * checkbox rows. Errors come from the shared useSubmit hook.
 */
import type { ComponentProps, ReactNode } from "react";
import { InputError } from "@/components/shared/input-error";
import { cn } from "@/lib/utils";

const control = "flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20";

export function StField({ id, label, hint, optional, error, children, className }: { id: string; label: ReactNode; hint?: ReactNode; optional?: boolean; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 content-start gap-1.5 text-sm", className)}>
      <label htmlFor={id} className="text-xs font-medium text-foreground">
        {label}
        {optional && <span className="font-normal text-muted-foreground"> · optional</span>}
      </label>
      {children}
      {hint && !error && <span className="text-xs leading-5 text-muted-foreground">{hint}</span>}
      <InputError message={error} />
    </div>
  );
}

export function TextInput({ className, invalid, ...props }: ComponentProps<"input"> & { invalid?: boolean }) {
  return <input aria-invalid={invalid || undefined} className={cn(control, className)} {...props} />;
}

export function TextArea({ className, invalid, ...props }: ComponentProps<"textarea"> & { invalid?: boolean }) {
  return <textarea aria-invalid={invalid || undefined} className={cn(control, "h-auto min-h-20 py-2 leading-6", className)} {...props} />;
}

export function NativeSelect({ className, invalid, children, ...props }: ComponentProps<"select"> & { invalid?: boolean }) {
  return (
    <select aria-invalid={invalid || undefined} className={cn(control, "pr-8", className)} {...props}>
      {children}
    </select>
  );
}

/** Dollar input with a "$" prefix and decimal keypad. */
export function DollarInput({ className, invalid, suffix, ...props }: ComponentProps<"input"> & { invalid?: boolean; suffix?: string }) {
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
        $
      </span>
      <input inputMode="decimal" autoComplete="off" aria-invalid={invalid || undefined} className={cn(control, "pl-7 tabular-nums", suffix && "pr-20", className)} {...props} />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
    </div>
  );
}

export function CheckRow({ id, label, hint, checked, onChange }: { id: string; label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2.5 text-sm max-md:min-h-11 max-md:py-2">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 rounded border-input accent-primary max-md:size-5" />
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2 border-t pt-4", className)}>{children}</div>;
}

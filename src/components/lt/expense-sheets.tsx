"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatISODate } from "@/lib/dates";
import { centsToInput, formatCents } from "@/lib/money";
import { everyText } from "@/lib/expenses/recurrence";
import type { ExpenseFormDeps, ExpenseRow, RecurringRow } from "@/server/lt/expenses";
import {
  recordExpenseAction,
  recurringStateAction,
  saveExpenseCategoryAction,
  saveRecurringAction,
  updateExpenseAction,
  voidExpenseAction,
} from "@/app/(staff)/lt/actions";
import { DateInput, Field, FormSheet, MoneyInput, useSubmit } from "./form";

// Adapted from OpenKOS (Apache-2.0): expense and recurring expense forms.

const NONE = "__none__";
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx";

function Choice({ id, value, onChange, options, placeholder, invalid }: { id: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder: string; invalid?: boolean }) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const categoryOptions = (deps: ExpenseFormDeps) => deps.categories.map((c) => ({ value: c.id, label: c.scheduleELine ? `${c.name} (line ${c.scheduleELine})` : c.name }));

function UnitChoice({ deps, propertyId, value, onChange, error }: { deps: ExpenseFormDeps; propertyId: string; value: string; onChange: (v: string) => void; error?: string }) {
  const units = deps.properties.find((p) => p.id === propertyId)?.units ?? [];
  if (!units.length) return null;
  return (
    <Field id="unitId" label="Unit" optional error={error} hint="Leave as Whole property for shared costs.">
      <Choice
        id="unitId"
        value={value || NONE}
        onChange={(v) => onChange(v === NONE ? "" : v)}
        placeholder="Whole property"
        options={[{ value: NONE, label: "Whole property" }, ...units.map((u) => ({ value: u.id, label: u.name }))]}
      />
    </Field>
  );
}

function ReceiptField({ file, onChange, error, hint }: { file: File | null; onChange: (f: File | null) => void; error?: string; hint: string }) {
  const tooBig = !!file && file.size > 10 * 1024 * 1024;
  return (
    <Field id="receipt" label="Receipt" optional error={error ?? (tooBig ? "Files can be up to 10 MB." : undefined)} hint={hint}>
      <Input id="receipt" type="file" accept={ACCEPT} aria-invalid={!!error || tooBig} onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </Field>
  );
}

/** Record a new expense, or edit one (amount, date and property are fixed once recorded). */
export function ExpenseSheet({ deps, expense, open, onOpenChange }: { deps: ExpenseFormDeps; expense?: ExpenseRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const editing = !!expense;
  const single = deps.properties.length === 1 ? deps.properties[0].id : "";
  const [v, setV] = useState({
    propertyId: expense?.property.id ?? single,
    unitId: expense?.unit?.id ?? "",
    categoryId: expense?.category.id ?? "",
    incurredOn: expense?.incurredOn ?? deps.today,
    amount: expense ? centsToInput(expense.amountCents) : "",
    vendor: expense?.vendor ?? "",
    description: expense?.description ?? "",
    reference: expense?.reference ?? "",
    notes: expense?.notes ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x, ...(k === "propertyId" ? { unitId: "" } : {}) }));
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const onSubmit = () => {
    const f = new FormData();
    const fields = editing
      ? { unitId: v.unitId, categoryId: v.categoryId, vendor: v.vendor, description: v.description, reference: v.reference, notes: v.notes }
      : v;
    for (const [k, x] of Object.entries(fields)) f.set(k, x);
    if (file) f.set("receipt", file);
    submit(() => (editing ? updateExpenseAction(expense.id, f) : recordExpenseAction(f)));
  };
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit Expense" : "Record Expense"}
      description={editing ? `${formatCents(expense.amountCents)} on ${formatISODate(expense.incurredOn)} at ${expense.property.name}` : "Money spent on a property."}
      pending={pending}
      submitLabel={editing ? "Save" : "Record Expense"}
      formError={errors.form}
      onSubmit={onSubmit}
    >
      {editing ? (
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          The amount, date and property can&apos;t be changed. If they&apos;re wrong, void this expense and record it again.
        </p>
      ) : (
        <>
          <Field id="propertyId" label="Property" error={errors.propertyId}>
            <Choice id="propertyId" value={v.propertyId} onChange={set("propertyId")} placeholder="Choose a property" invalid={!!errors.propertyId} options={deps.properties.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="amount" label="Amount" error={errors.amount}>
              <MoneyInput id="amount" value={v.amount} onChange={set("amount")} invalid={!!errors.amount} />
            </Field>
            <Field id="incurredOn" label="Date" error={errors.incurredOn}>
              <DateInput id="incurredOn" value={v.incurredOn} onChange={set("incurredOn")} max={deps.today} invalid={!!errors.incurredOn} />
            </Field>
          </div>
        </>
      )}
      <UnitChoice deps={deps} propertyId={v.propertyId} value={v.unitId} onChange={set("unitId")} error={errors.unitId} />
      <Field id="categoryId" label="Category" error={errors.categoryId} hint="Categories follow the Schedule E lines of your tax return.">
        <Choice id="categoryId" value={v.categoryId} onChange={set("categoryId")} placeholder="Choose a category" invalid={!!errors.categoryId} options={categoryOptions(deps)} />
      </Field>
      <Field id="vendor" label="Paid to" optional error={errors.vendor}>
        <Input id="vendor" value={v.vendor} onChange={(e) => set("vendor")(e.target.value)} placeholder="e.g. Ace Plumbing" />
      </Field>
      <Field id="description" label="What for" optional error={errors.description}>
        <Input id="description" value={v.description} onChange={(e) => set("description")(e.target.value)} placeholder="e.g. Replaced kitchen faucet" />
      </Field>
      <Field id="reference" label="Check or invoice number" optional error={errors.reference}>
        <Input id="reference" value={v.reference} onChange={(e) => set("reference")(e.target.value)} />
      </Field>
      <ReceiptField file={file} onChange={setFile} error={errors.receipt} hint={editing && expense.receipts.length ? "Adds another receipt." : "PDF, JPG, PNG or Word, up to 10 MB."} />
      <Field id="notes" label="Notes" optional error={errors.notes}>
        <Textarea id="notes" rows={3} value={v.notes} onChange={(e) => set("notes")(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

export function VoidExpenseDialog({ expense, open, onOpenChange }: { expense: ExpenseRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState("");
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Void expense"
      description={
        <>
          Void the {formatCents(expense.amountCents)} expense{expense.vendor ? ` paid to ${expense.vendor}` : ""} on {formatISODate(expense.incurredOn)}? It stays on record
          but no longer counts in totals. This cannot be undone.
        </>
      }
      confirmLabel="Void Expense"
      destructive
      pending={pending}
      onConfirm={() => submit(() => voidExpenseAction(expense.id, { reason }))}
    >
      <Field id="reason" label="Reason" error={errors.reason ?? errors.form}>
        <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice" aria-invalid={!!errors.reason} />
      </Field>
    </ConfirmDialog>
  );
}

const UNIT_OPTIONS = [
  { value: "week", label: "Week(s)" },
  { value: "month", label: "Month(s)" },
  { value: "year", label: "Year(s)" },
];

/** Add a recurring bill, or change one (changes apply to dates not yet recorded). */
export function RecurringSheet({ deps, bill, open, onOpenChange }: { deps: ExpenseFormDeps; bill?: RecurringRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const editing = !!bill;
  const single = deps.properties.length === 1 ? deps.properties[0].id : "";
  const [v, setV] = useState({
    propertyId: bill?.property.id ?? single,
    unitId: bill?.unit?.id ?? "",
    categoryId: bill?.category.id ?? "",
    amount: bill ? centsToInput(bill.amountCents) : "",
    vendor: bill?.vendor ?? "",
    description: bill?.description ?? "",
    everyCount: String(bill?.everyCount ?? 1),
    everyUnit: (bill?.everyUnit ?? "month") as string,
    startDate: bill?.startDate ?? deps.today,
    endDate: bill?.endDate ?? "",
  });
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x, ...(k === "propertyId" ? { unitId: "" } : {}) }));
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const past = !editing && v.startDate && v.startDate <= deps.today;
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit Recurring Bill" : "Add Recurring Bill"}
      description={editing ? `${everyText(bill.everyCount, bill.everyUnit)} since ${formatISODate(bill.startDate)} at ${bill.property.name}. Changes apply to dates not yet recorded.` : "A bill that repeats, like insurance or lawn care. Each due date is recorded as an expense."}
      pending={pending}
      submitLabel={editing ? "Save" : "Add Bill"}
      formError={errors.form}
      onSubmit={() =>
        submit(() =>
          saveRecurringAction(
            bill?.id ?? null,
            editing
              ? { categoryId: v.categoryId, unitId: v.unitId, amount: v.amount, vendor: v.vendor, description: v.description, endDate: v.endDate }
              : { ...v, everyCount: Number(v.everyCount) || 0 },
          ),
        )
      }
    >
      {!editing && (
        <Field id="propertyId" label="Property" error={errors.propertyId}>
          <Choice id="propertyId" value={v.propertyId} onChange={set("propertyId")} placeholder="Choose a property" invalid={!!errors.propertyId} options={deps.properties.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
      )}
      <UnitChoice deps={deps} propertyId={v.propertyId} value={v.unitId} onChange={set("unitId")} error={errors.unitId} />
      <Field id="categoryId" label="Category" error={errors.categoryId}>
        <Choice id="categoryId" value={v.categoryId} onChange={set("categoryId")} placeholder="Choose a category" invalid={!!errors.categoryId} options={categoryOptions(deps)} />
      </Field>
      <Field id="amount" label="Amount each time" error={errors.amount}>
        <MoneyInput id="amount" value={v.amount} onChange={set("amount")} invalid={!!errors.amount} />
      </Field>
      {!editing && (
        <>
          <div className="grid grid-cols-[6rem_1fr] gap-4">
            <Field id="everyCount" label="Every" error={errors.everyCount}>
              <Input id="everyCount" inputMode="numeric" value={v.everyCount} onChange={(e) => set("everyCount")(e.target.value)} aria-invalid={!!errors.everyCount} />
            </Field>
            <Field id="everyUnit" label="Period" error={errors.everyUnit}>
              <Choice id="everyUnit" value={v.everyUnit} onChange={set("everyUnit")} placeholder="Period" options={UNIT_OPTIONS} />
            </Field>
          </div>
          <Field id="startDate" label="First date" error={errors.startDate} hint={past ? "Dates from this one up to today are recorded right away." : undefined}>
            <DateInput id="startDate" value={v.startDate} onChange={set("startDate")} invalid={!!errors.startDate} />
          </Field>
        </>
      )}
      <Field id="endDate" label="Last date" optional error={errors.endDate} hint="Leave empty to keep going until you end it.">
        <DateInput id="endDate" value={v.endDate} onChange={set("endDate")} min={v.startDate} invalid={!!errors.endDate} />
      </Field>
      <Field id="vendor" label="Paid to" optional error={errors.vendor}>
        <Input id="vendor" value={v.vendor} onChange={(e) => set("vendor")(e.target.value)} placeholder="e.g. State Farm" />
      </Field>
      <Field id="description" label="What for" optional error={errors.description}>
        <Input id="description" value={v.description} onChange={(e) => set("description")(e.target.value)} placeholder="e.g. Landlord policy" />
      </Field>
    </FormSheet>
  );
}

export function RecurringStateDialog({ bill, action, open, onOpenChange }: { bill: RecurringRow; action: "pause" | "resume" | "end"; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { submit, pending } = useSubmit(() => onOpenChange(false));
  const name = bill.vendor ?? bill.category.name;
  const copy = {
    pause: { title: "Pause recurring bill", text: `No new ${name} expenses are recorded until you resume it.`, label: "Pause" },
    resume: { title: "Resume recurring bill", text: `Dates missed while paused are skipped. ${name} carries on from its next date.`, label: "Resume" },
    end: { title: "End recurring bill", text: `No more ${name} expenses are recorded. Expenses already recorded stay. This cannot be undone.`, label: "End Bill" },
  }[action];
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.text}
      confirmLabel={copy.label}
      destructive={action === "end"}
      pending={pending}
      onConfirm={() => submit(() => recurringStateAction(bill.id, { action }))}
    />
  );
}

type Category = { id: string; name: string; scheduleELine: number | null; isActive: boolean; _count: { expenses: number } };

/** Add, rename or turn off categories (never deleted: old expenses keep theirs). */
export function CategoriesSheet({ categories, open, onOpenChange }: { categories: Category[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [v, setV] = useState({ name: "", scheduleELine: "", isActive: true });
  const { submit, pending, errors } = useSubmit(() => setEditing(null));
  const start = (c: Category | "new") => {
    setEditing(c);
    setV(c === "new" ? { name: "", scheduleELine: "", isActive: true } : { name: c.name, scheduleELine: c.scheduleELine ? String(c.scheduleELine) : "", isActive: c.isActive });
  };
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Expense Categories"
      description="Each category maps to a line of Schedule E (Form 1040), so year-end totals match your tax return."
      pending={pending}
      submitLabel={editing ? "Save Category" : "Done"}
      formError={errors.form}
      onSubmit={() =>
        editing ? submit(() => saveExpenseCategoryAction(editing === "new" ? null : editing.id, v)) : onOpenChange(false)
      }
    >
      {editing ? (
        <>
          <Field id="name" label="Name" error={errors.name}>
            <Input id="name" value={v.name} onChange={(e) => setV((p) => ({ ...p, name: e.target.value }))} aria-invalid={!!errors.name} autoFocus />
          </Field>
          <Field id="scheduleELine" label="Schedule E line" optional error={errors.scheduleELine} hint="5 to 19. Line 19 is Other.">
            <Input id="scheduleELine" inputMode="numeric" value={v.scheduleELine} onChange={(e) => setV((p) => ({ ...p, scheduleELine: e.target.value }))} aria-invalid={!!errors.scheduleELine} />
          </Field>
          <label htmlFor="isActive" className="flex items-start gap-3 text-sm">
            <Checkbox id="isActive" checked={v.isActive} onCheckedChange={(c) => setV((p) => ({ ...p, isActive: c === true }))} className="mt-0.5" />
            <span>
              Available for new expenses
              <span className="block text-muted-foreground">Turned-off categories stay on past expenses.</span>
            </span>
          </label>
          <Button type="button" variant="ghost" className="px-0" onClick={() => setEditing(null)} disabled={pending}>
            Back to the list
          </Button>
        </>
      ) : (
        <>
          <ul className="divide-y rounded-md border">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className={c.isActive ? "flex-1" : "flex-1 text-muted-foreground line-through"}>{c.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{c.scheduleELine ? `Line ${c.scheduleELine}` : "—"}</span>
                <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Edit ${c.name}`} onClick={() => start(c)}>
                  <Pencil className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" onClick={() => start("new")}>
            <Plus className="size-4" /> Add Category
          </Button>
        </>
      )}
    </FormSheet>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { centsToInput } from "@/lib/money";
import type { TicketFormDeps } from "@/server/lt/maintenance";
import { assignTicketAction, deleteTicketAction, saveTicketAction, ticketStatusAction } from "@/app/(staff)/lt/actions";
import { Field, FormSheet, MoneyInput, useSubmit } from "./form";

export const PRIORITY_OPTIONS = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

const COMMON = "__common";

export type TicketFacts = {
  id: string;
  reference: string;
  title: string;
  description?: string | null;
  priority: string;
  status: string;
  blocksUnit: boolean;
  costCents: number | null;
  unit: { id: string; name: string } | null;
  property: { id: string; name: string };
  assignee: { id: string; name: string } | null;
};

function PrioritySelect({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Field id="priority" label="Priority" error={error}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="priority" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PRIORITY_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

// Adapted from OpenKOS (Apache-2.0): ticket-form-sheet (new ticket).
export function NewTicketSheet({
  deps,
  defaults,
  open,
  onOpenChange,
}: {
  deps: TicketFormDeps;
  defaults?: { propertyId?: string; unitId?: string };
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const router = useRouter();
  const [v, setV] = useState({
    propertyId: defaults?.propertyId ?? (deps.length === 1 ? deps[0].id : ""),
    unitId: defaults?.unitId ?? COMMON,
    title: "",
    description: "",
    priority: "medium",
    blocksUnit: false,
  });
  const { submit, pending, errors } = useSubmit((r) => {
    onOpenChange(false);
    if (r.values?.id) router.push(`/lt/maintenance/${r.values.id}`);
  });
  const property = deps.find((p) => p.id === v.propertyId);
  const unit = property?.units.find((u) => u.id === v.unitId);
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="New Ticket"
      description="Report a maintenance issue."
      pending={pending}
      submitLabel="Create Ticket"
      formError={errors.form}
      onSubmit={() => submit(() => saveTicketAction(null, { ...v, unitId: v.unitId === COMMON ? "" : v.unitId, blocksUnit: v.unitId !== COMMON && v.blocksUnit }))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="propertyId" label="Property" error={errors.propertyId}>
          <Select value={v.propertyId} onValueChange={(propertyId) => setV((p) => ({ ...p, propertyId, unitId: COMMON, blocksUnit: false }))}>
            <SelectTrigger id="propertyId" className="w-full" aria-invalid={!!errors.propertyId}>
              <SelectValue placeholder="Choose a property" />
            </SelectTrigger>
            <SelectContent>
              {deps.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="unitId" label="Location" error={errors.unitId}>
          <Select value={v.unitId} onValueChange={(unitId) => setV((p) => ({ ...p, unitId, blocksUnit: unitId === COMMON ? false : p.blocksUnit }))} disabled={!property}>
            <SelectTrigger id="unitId" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMMON}>Common area / whole property</SelectItem>
              {property?.units.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                  {u.tenant ? ` · ${u.tenant}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {unit && (
        <label htmlFor="blocksUnit" className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox id="blocksUnit" checked={v.blocksUnit} onCheckedChange={(c) => setV((p) => ({ ...p, blocksUnit: c === true }))} className="mt-0.5" />
          <span className="text-sm">
            <span className="block font-medium">Block unit for maintenance</span>
            <span className="block text-muted-foreground">
              {unit.tenant
                ? `${unit.name} shows Maintenance until this is closed. ${unit.tenant} stays on the lease; use Move to Another Unit on the lease if they need to move.`
                : `${unit.name} can't be leased until this is closed.`}
            </span>
          </span>
        </label>
      )}
      <Field id="title" label="Title" error={errors.title}>
        <Input id="title" value={v.title} onChange={(e) => setV((p) => ({ ...p, title: e.target.value }))} placeholder="e.g. Leaking faucet" aria-invalid={!!errors.title} />
      </Field>
      <Field id="description" label="Description" error={errors.description} optional>
        <Textarea id="description" rows={4} value={v.description} onChange={(e) => setV((p) => ({ ...p, description: e.target.value }))} />
      </Field>
      <PrioritySelect value={v.priority} onChange={(priority) => setV((p) => ({ ...p, priority }))} error={errors.priority} />
    </FormSheet>
  );
}

export function EditTicketSheet({ ticket, open, onOpenChange }: { ticket: TicketFacts; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({
    title: ticket.title,
    description: ticket.description ?? "",
    priority: ticket.priority,
    cost: ticket.costCents === null ? "" : centsToInput(ticket.costCents),
  });
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Edit Ticket"
      description={ticket.reference}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => saveTicketAction(ticket.id, v))}
    >
      <Field id="title" label="Title" error={errors.title}>
        <Input id="title" value={v.title} onChange={(e) => setV((p) => ({ ...p, title: e.target.value }))} aria-invalid={!!errors.title} />
      </Field>
      <Field id="description" label="Description" error={errors.description} optional>
        <Textarea id="description" rows={4} value={v.description} onChange={(e) => setV((p) => ({ ...p, description: e.target.value }))} />
      </Field>
      <PrioritySelect value={v.priority} onChange={(priority) => setV((p) => ({ ...p, priority }))} error={errors.priority} />
      <Field id="cost" label="Cost" error={errors.cost} optional hint="What the repair cost, for your records. Record the bill under Expenses.">
        <MoneyInput id="cost" value={v.cost} onChange={(cost) => setV((p) => ({ ...p, cost }))} invalid={!!errors.cost} />
      </Field>
    </FormSheet>
  );
}

const STATUS_COPY = {
  in_progress: { title: "Start work", confirm: "Start", body: "Mark this ticket In progress." },
  resolved: { title: "Resolve ticket", confirm: "Resolve", body: "Mark the work done." },
  cancelled: { title: "Cancel ticket", confirm: "Cancel Ticket", body: "Close this ticket without doing the work." },
} as const;

/** Start / Resolve / Cancel (OpenKOS row actions), with resolution notes, cost and unit release. */
export function TicketStatusDialog({
  ticket,
  status,
  open,
  onOpenChange,
}: {
  ticket: TicketFacts;
  status: keyof typeof STATUS_COPY;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [notes, setNotes] = useState("");
  const [cost, setCost] = useState(ticket.costCents === null ? "" : centsToInput(ticket.costCents));
  const [keepUnitBlocked, setKeep] = useState(false);
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const copy = STATUS_COPY[status];
  const closing = status !== "in_progress";
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={
        <>
          <span className="font-medium">{ticket.reference}</span> · {ticket.title}. {copy.body}
        </>
      }
      confirmLabel={copy.confirm}
      destructive={status === "cancelled"}
      pending={pending}
      onConfirm={() => submit(() => ticketStatusAction(ticket.id, { status, resolutionNotes: notes, cost: status === "resolved" ? cost : "", keepUnitBlocked }))}
    >
      {closing && (
        <div className="space-y-4">
          <Field id="resolutionNotes" label={status === "resolved" ? "What was done" : "Reason"} error={errors.resolutionNotes ?? errors.form} optional>
            <Textarea id="resolutionNotes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {status === "resolved" && (
            <Field id="cost" label="Cost" error={errors.cost} optional>
              <MoneyInput id="cost" value={cost} onChange={setCost} invalid={!!errors.cost} />
            </Field>
          )}
          {ticket.blocksUnit && ticket.unit && (
            <label htmlFor="keepUnitBlocked" className="flex items-start gap-3 text-sm">
              <Checkbox id="keepUnitBlocked" checked={keepUnitBlocked} onCheckedChange={(c) => setKeep(c === true)} className="mt-0.5" />
              <span>
                Keep {ticket.unit.name} under Maintenance
                <span className="block text-muted-foreground">Otherwise it goes back to Occupied or Available once no other blocking ticket is open.</span>
              </span>
            </label>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}

export function AssignTicketDialog({
  ticket,
  staff,
  canAssignOthers,
  selfId,
  open,
  onOpenChange,
}: {
  ticket: TicketFacts;
  staff: { id: string; name: string; role: string }[];
  canAssignOthers: boolean;
  selfId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const choices = canAssignOthers ? staff : staff.filter((s) => s.id === selfId);
  const [assigneeId, setAssignee] = useState(ticket.assignee?.id ?? choices[0]?.id ?? "");
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Assign ticket"
      description={`${ticket.reference} · ${ticket.title}`}
      confirmLabel="Assign"
      pending={pending}
      onConfirm={() => submit(() => assignTicketAction(ticket.id, { assigneeId: assigneeId || null }))}
    >
      <Field id="assigneeId" label="Assign to" error={errors.assigneeId ?? errors.form}>
        <Select value={assigneeId} onValueChange={setAssignee}>
          <SelectTrigger id="assigneeId" className="w-full">
            <SelectValue placeholder="Choose someone" />
          </SelectTrigger>
          <SelectContent>
            {choices.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name} · {s.role}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </ConfirmDialog>
  );
}

export function DeleteTicketDialog({ ticket, open, onOpenChange, onDeleted }: { ticket: TicketFacts; open: boolean; onOpenChange: (o: boolean) => void; onDeleted?: () => void }) {
  const { submit, pending } = useSubmit(() => {
    onOpenChange(false);
    onDeleted?.();
  });
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete ticket"
      description={
        <>
          Delete <span className="font-medium">{ticket.reference}</span> ({ticket.title})? It disappears from lists; the audit log keeps a record.
          {ticket.blocksUnit && ticket.unit ? ` ${ticket.unit.name} is released if nothing else blocks it.` : ""}
        </>
      }
      confirmLabel="Delete"
      destructive
      pending={pending}
      onConfirm={() => submit(() => deleteTicketAction(ticket.id))}
    />
  );
}

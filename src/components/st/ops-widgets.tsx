"use client";

import { useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Check, CircleCheck, Hand, Pencil, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/components/lt/form";
import { formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/payments/allocate";
import { TASK_PRIORITY_LABELS, TASK_TYPE_LABELS, type ChecklistItem, type TaskStatusValue } from "@/lib/stays/ops";
import { agreementTermsAction, checklistAction, createTaskAction, receiveDepositAction, reissueAgreementAction, settleDepositAction, taskOpAction, updateTaskAction } from "@/app/(staff)/st/actions";
import { FormDialog } from "./dialogs";
import { DollarInput, FormActions, NativeSelect, StField, TextArea, TextInput } from "./form";
import { Callout, Section } from "./ui";
import { cn } from "@/lib/utils";

// ───────────────────────── Agreements ─────────────────────────

export function ReissueAgreement({ reservationId, hasCurrent }: { reservationId: string; hasCurrent: boolean }) {
  const [open, setOpen] = useState(false);
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <RotateCcw aria-hidden /> {hasCurrent ? "Re-issue" : "Issue agreement"}
      </Button>
      {open && (
        <FormDialog
          open
          onClose={() => setOpen(false)}
          title={hasCurrent ? "Re-issue the agreement?" : "Issue an agreement?"}
          description={hasCurrent ? "The unsigned agreement is voided and a new one is made with today's wording, house rules and policy. The guest signs the new one on their trip page." : "An agreement is made with today's wording, house rules and policy. The guest signs it on their trip page."}
          submitLabel={hasCurrent ? "Re-issue" : "Issue Agreement"}
          pending={pending}
          formError={errors.form}
          onSubmit={() => submit(() => reissueAgreementAction(reservationId))}
        />
      )}
    </>
  );
}

export function AgreementTermsForm({ initial, isDefault }: { initial: string; isDefault: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const { submit, pending, errors } = useSubmit(() => router.push("/st/agreements"));
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => agreementTermsAction({ stayAgreementTerms: v })); }} className="space-y-6">
      {isDefault && <Callout title="Using the starter wording">This is general wording to start from, not legal advice. Have it checked for your state and edit it to fit.</Callout>}
      <Section title="Terms" description="Stay details, house rules and the cancellation policy are added to each agreement automatically.">
        <StField id="terms" label="Agreement terms" error={errors.stayAgreementTerms} hint="Plain text. Numbered paragraphs read well.">
          <TextArea id="terms" rows={18} value={v} onChange={(e) => setV(e.target.value)} maxLength={20000} className="font-mono text-sm" />
        </StField>
      </Section>
      <FormActions>
        <Button type="submit" disabled={pending || v === initial}>{pending && <Spinner />} Save Wording</Button>
        <Button asChild variant="ghost"><Link href="/st/agreements">Cancel</Link></Button>
      </FormActions>
      <p className="text-xs text-muted-foreground">Agreements already issued keep the wording they were issued with. Re-issue an unsigned one to update it.</p>
    </form>
  );
}

// ───────────────────────── Deposits ─────────────────────────

export function ReceiveDeposit({ reservationId, amountCents, today }: { reservationId: string; amountCents: number; today: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ receivedOn: today, method: "zelle", reference: "" });
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Mark received</Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title="Deposit received" description={`${formatCents(amountCents)} held for this stay, outside the app.`} submitLabel="Save" pending={pending} formError={errors.form} onSubmit={() => submit(() => receiveDepositAction(reservationId, v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="receivedOn" label="Received on" error={errors.receivedOn}>
              <TextInput id="receivedOn" type="date" max={today} value={v.receivedOn} onChange={(e) => setV({ ...v, receivedOn: e.target.value })} invalid={!!errors.receivedOn} />
            </StField>
            <StField id="method" label="Method" error={errors.method}>
              <NativeSelect id="method" value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
              </NativeSelect>
            </StField>
          </div>
          <StField id="reference" label="Reference" optional error={errors.reference}>
            <TextInput id="reference" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} />
          </StField>
        </FormDialog>
      )}
    </>
  );
}

export function SettleDeposit({ reservationId, amountCents, today }: { reservationId: string; amountCents: number; today: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ outcome: "released", settledOn: today, kept: "", keptReason: "" });
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Settle</Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title="Settle the deposit" description={`Record what happened to the ${formatCents(amountCents)} deposit. This is final.`} submitLabel="Save" pending={pending} formError={errors.form} onSubmit={() => submit(() => settleDepositAction(reservationId, v))}>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Outcome</legend>
            {([["released", `Returned in full (${formatCents(amountCents)})`], ["partially_kept", "Kept part, returned the rest"], ["kept", "Kept all of it"]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="radio" name="outcome" value={k} checked={v.outcome === k} onChange={() => setV({ ...v, outcome: k })} className="size-4" />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <StField id="settledOn" label="Date" error={errors.settledOn}>
              <TextInput id="settledOn" type="date" max={today} value={v.settledOn} onChange={(e) => setV({ ...v, settledOn: e.target.value })} invalid={!!errors.settledOn} />
            </StField>
            {v.outcome === "partially_kept" && (
              <StField id="kept" label="Amount kept" error={errors.kept}>
                <DollarInput id="kept" value={v.kept} onChange={(e) => setV({ ...v, kept: e.target.value })} invalid={!!errors.kept} />
              </StField>
            )}
          </div>
          {v.outcome !== "released" && (
            <StField id="keptReason" label="Why it was kept" error={errors.keptReason} hint="Tell the guest the same.">
              <TextArea id="keptReason" rows={2} value={v.keptReason} onChange={(e) => setV({ ...v, keptReason: e.target.value })} invalid={!!errors.keptReason} />
            </StField>
          )}
        </FormDialog>
      )}
    </>
  );
}

// ───────────────────────── Tasks ─────────────────────────

type Assignee = { id: string; name: string; role: string };
type TaskValues = { unitId: string; type: string; title: string; priority: string; dueOn: string; dueTime: string; assigneeId: string; notes: string };

function TaskFields({ v, set, errors, assignees, units }: { v: TaskValues; set: (k: keyof TaskValues, val: string) => void; errors: Record<string, string>; assignees: Assignee[]; units?: { id: string; label: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      {units && (
        <StField id="unitId" label="Unit" error={errors.unitId} className="sm:col-span-6">
          <NativeSelect id="unitId" value={v.unitId} onChange={(e) => set("unitId", e.target.value)} invalid={!!errors.unitId}>
            <option value="" disabled>Choose a unit</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </NativeSelect>
        </StField>
      )}
      <StField id="title" label="Title" error={errors.title} className="sm:col-span-6">
        <TextInput id="title" value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={200} invalid={!!errors.title} />
      </StField>
      <StField id="type" label="Type" error={errors.type} className="sm:col-span-3">
        <NativeSelect id="type" value={v.type} onChange={(e) => set("type", e.target.value)}>
          {Object.entries(TASK_TYPE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
      </StField>
      <StField id="priority" label="Priority" error={errors.priority} className="sm:col-span-3">
        <NativeSelect id="priority" value={v.priority} onChange={(e) => set("priority", e.target.value)}>
          {Object.entries(TASK_PRIORITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
      </StField>
      <StField id="dueOn" label="Due" error={errors.dueOn} className="sm:col-span-3">
        <TextInput id="dueOn" type="date" value={v.dueOn} onChange={(e) => set("dueOn", e.target.value)} invalid={!!errors.dueOn} />
      </StField>
      <StField id="dueTime" label="By" optional error={errors.dueTime} className="sm:col-span-3">
        <TextInput id="dueTime" type="time" value={v.dueTime} onChange={(e) => set("dueTime", e.target.value)} invalid={!!errors.dueTime} />
      </StField>
      <StField id="assigneeId" label="Assigned to" optional error={errors.assigneeId} className="sm:col-span-6" hint={assignees.length ? undefined : "No one else can see this property's tasks yet."}>
        <NativeSelect id="assigneeId" value={v.assigneeId} onChange={(e) => set("assigneeId", e.target.value)} invalid={!!errors.assigneeId}>
          <option value="">Not assigned</option>
          {assignees.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}
        </NativeSelect>
      </StField>
      <StField id="notes" label="Notes" optional error={errors.notes} className="sm:col-span-6">
        <TextArea id="notes" rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
      </StField>
    </div>
  );
}

export function NewTaskForm({ units, assignees, today, initialUnit }: { units: { id: string; label: string; propertyId: string }[]; assignees: Record<string, Assignee[]>; today: string; initialUnit: string }) {
  const router = useRouter();
  const [v, setV] = useState<TaskValues>({ unitId: initialUnit, type: "turnover_clean", title: "", priority: "normal", dueOn: today, dueTime: "", assigneeId: "", notes: "" });
  const [items, setItems] = useState<string[]>([]);
  const [item, setItem] = useState("");
  const { submit, pending, errors } = useSubmit((r) => router.push(`/st/tasks/${r.values?.id}`));
  const propertyId = units.find((u) => u.id === v.unitId)?.propertyId;
  const set = (k: keyof TaskValues, val: string) => setV((p) => ({ ...p, [k]: val, ...(k === "unitId" ? { assigneeId: "" } : {}) }));
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => createTaskAction({ ...v, checklist: items.map((label) => ({ label, done: false })) })); }} className="max-w-3xl space-y-6">
      {errors.form && <Callout live tone="warning" title="That wasn't saved">{errors.form}</Callout>}
      <Section title="Task">
        <TaskFields v={v} set={set} errors={errors} assignees={propertyId ? (assignees[propertyId] ?? []) : []} units={units} />
      </Section>
      <Section title="Checklist" description="Optional. Steps to tick off.">
        <ul className="space-y-1.5">
          {items.map((x, i) => (
            <li key={`${x}-${i}`} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
              {x}
              <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${x}`} onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <TextInput aria-label="New checklist item" value={item} onChange={(e) => setItem(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (item.trim()) { setItems([...items, item.trim()]); setItem(""); } } }} placeholder="Add a step" maxLength={200} />
          <Button type="button" variant="outline" disabled={!item.trim()} onClick={() => { setItems([...items, item.trim()]); setItem(""); }}><Plus aria-hidden /> Add</Button>
        </div>
      </Section>
      <FormActions>
        <Button type="submit" disabled={pending}>{pending && <Spinner />} Create Task</Button>
        <Button asChild variant="ghost"><Link href="/st/tasks">Cancel</Link></Button>
      </FormActions>
    </form>
  );
}

export function EditTask({ task, assignees }: { task: { id: string; type: string; title: string; priority: string; dueOn: string; dueTime: string | null; assigneeId: string | null; notes: string | null }; assignees: Assignee[] }) {
  const [open, setOpen] = useState(false);
  const init = (): TaskValues => ({ unitId: "", type: task.type, title: task.title, priority: task.priority, dueOn: task.dueOn, dueTime: task.dueTime ?? "", assigneeId: task.assigneeId ?? "", notes: task.notes ?? "" });
  const [v, setV] = useState<TaskValues>(init);
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setV(init()); setOpen(true); }}><Pencil aria-hidden /> Edit</Button>
      {open && (
        <FormDialog open onClose={() => setOpen(false)} title="Edit task" submitLabel="Save Task" pending={pending} formError={errors.form} onSubmit={() => submit(() => updateTaskAction(task.id, { ...v, unitId: undefined }))}>
          <TaskFields v={v} set={(k, val) => setV((p) => ({ ...p, [k]: val }))} errors={errors} assignees={assignees} />
        </FormDialog>
      )}
    </>
  );
}

export function TaskActions({ id, status, mine, canTake }: { id: string; status: TaskStatusValue; mine: boolean; canTake: boolean }) {
  const [doneOpen, setDoneOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const { submit, pending, errors } = useSubmit(() => { setDoneOpen(false); setCancelOpen(false); });
  const open = status === "open" || status === "in_progress";
  return (
    <>
      {open && (
        <Button size="sm" onClick={() => { setNotes(""); setDoneOpen(true); }}>
          <CircleCheck aria-hidden /> Mark Done
        </Button>
      )}
      {status === "open" && <Button size="sm" variant="outline" disabled={pending} onClick={() => submit(() => taskOpAction(id, { op: "start" }))}><Play aria-hidden /> Start</Button>}
      {open && !mine && canTake && <Button size="sm" variant="outline" disabled={pending} onClick={() => submit(() => taskOpAction(id, { op: "take" }))}><Hand aria-hidden /> Take It</Button>}
      {open && <Button size="sm" variant="ghost" onClick={() => setCancelOpen(true)}><Ban aria-hidden /> Cancel Task</Button>}
      {!open && <Button size="sm" variant="outline" disabled={pending} onClick={() => submit(() => taskOpAction(id, { op: "reopen" }))}><RotateCcw aria-hidden /> Reopen</Button>}
      {doneOpen && (
        <FormDialog open onClose={() => setDoneOpen(false)} title="Mark this task done?" submitLabel="Mark Done" pending={pending} formError={errors.form} onSubmit={() => submit(() => taskOpAction(id, { op: "done", completionNotes: notes }))}>
          <StField id="completionNotes" label="Notes" optional error={errors.completionNotes} hint="Anything the next person should know: damage, supplies running low.">
            <TextArea id="completionNotes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </StField>
        </FormDialog>
      )}
      {cancelOpen && <FormDialog open onClose={() => setCancelOpen(false)} title="Cancel this task?" description="It stays on record as cancelled. You can reopen it." submitLabel="Cancel Task" pending={pending} formError={errors.form} onSubmit={() => submit(() => taskOpAction(id, { op: "cancel" }))} />}
    </>
  );
}

export function Checklist({ id, items, editable }: { id: string; items: ChecklistItem[]; editable: boolean }) {
  const [label, setLabel] = useState("");
  const { submit, pending, errors } = useSubmit(() => setLabel(""));
  // Show a tick at once; React drops it again if the save fails.
  const [shown, tick] = useOptimistic(items, (cur, t: { index: number; done: boolean }) => cur.map((x, j) => (j === t.index ? { ...x, done: t.done } : x)));
  const done = shown.filter((x) => x.done).length;
  return (
    <div>
      {items.length > 0 && (
        <div className="px-4 pt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done} aria-label="Checklist progress">
            <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{done} of {items.length} done</p>
        </div>
      )}
      <ul className="divide-y">
        {shown.map((x, i) => (
          <li key={`${x.label}-${i}`} className="flex items-center gap-3 px-4 py-2">
            <label className={cn("flex min-h-9 flex-1 cursor-pointer items-center gap-3 text-sm", !editable && "cursor-default")}>
              <input type="checkbox" className="size-5 shrink-0 accent-foreground" checked={x.done} disabled={!editable || pending} onChange={(e) => {
                const next = e.target.checked;
                submit(async () => {
                  tick({ index: i, done: next });
                  return checklistAction(id, { op: "toggle", index: i, done: next });
                });
              }} />
              <span className={cn(x.done && "text-muted-foreground line-through")}>{x.label}</span>
            </label>
            {editable && <Button size="icon" variant="ghost" aria-label={`Remove ${x.label}`} disabled={pending} onClick={() => submit(() => checklistAction(id, { op: "remove", index: i }))}><Trash2 aria-hidden /></Button>}
          </li>
        ))}
        {!items.length && <li className="px-4 py-4 text-sm text-muted-foreground">No checklist.</li>}
      </ul>
      {editable && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); submit(() => checklistAction(id, { op: "add", label })); }} className="flex gap-2 border-t p-4">
          <TextInput aria-label="New checklist item" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Add a step" maxLength={200} invalid={!!errors.label} />
          <Button type="submit" variant="outline" disabled={pending || !label.trim()}><Check aria-hidden /> Add</Button>
        </form>
      )}
    </div>
  );
}

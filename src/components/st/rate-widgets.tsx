"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSubmit } from "@/components/lt/form";
import { addDays, formatISODate } from "@/lib/dates";
import { CANCELLATION_TYPE_LABELS } from "@/lib/stays/listing";
import { savePolicyAction } from "@/app/(staff)/st/actions";
import { FormDialog } from "./dialogs";
import { CheckRow, NativeSelect, StField, TextArea, TextInput } from "./form";
import { EmptyRow, Muted, Pill, Section } from "./ui";

// ───────────────────────── Cancellation policies ─────────────────────────

export type PolicyRow = { id: string; name: string; type: keyof typeof CANCELLATION_TYPE_LABELS; summary: string; fullTerms: string | null; freeCancelDays: number; isActive: boolean; uses: number };

export function PoliciesPanel({ policies, canManage }: { policies: PolicyRow[]; canManage: boolean }) {
  const [edit, setEdit] = useState<PolicyRow | "new" | null>(null);
  return (
    <Section
      title="Cancellation policies"
      count={policies.length}
      description="The terms guests agree to. Each unit picks one on its Booking Site tab."
      action={
        canManage && (
          <Button size="sm" variant="ghost" onClick={() => setEdit("new")}>
            <Plus aria-hidden /> Add policy
          </Button>
        )
      }
      flush
    >
      {policies.length ? (
        <ul className="divide-y">
          {policies.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {p.name} <Pill>{CANCELLATION_TYPE_LABELS[p.type]}</Pill> {!p.isActive && <Pill>Off</Pill>}
                </p>
                <p className="text-xs text-muted-foreground">{p.summary}</p>
              </div>
              <Muted className="hidden shrink-0 text-xs sm:block">{p.uses ? `In use ${p.uses}×` : "Not used"}</Muted>
              {canManage && (
                <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}>
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyRow>No policies yet. Add one so guests know the refund rules.</EmptyRow>
      )}
      {edit && <PolicyDialog policy={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function PolicyDialog({ policy, onClose }: { policy: PolicyRow | null; onClose: () => void }) {
  const [v, setV] = useState({
    name: policy?.name ?? "",
    type: policy?.type ?? "moderate",
    summary: policy?.summary ?? "",
    fullTerms: policy?.fullTerms ?? "",
    freeCancelDays: String(policy?.freeCancelDays ?? 5),
    isActive: policy?.isActive ?? true,
  });
  const { submit, pending, errors } = useSubmit(onClose);
  return (
    <FormDialog
      open
      onClose={onClose}
      title={policy ? "Edit policy" : "Add policy"}
      description="Changes apply to new bookings. Signed agreements keep the terms they were signed with."
      submitLabel={policy ? "Save Policy" : "Add Policy"}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => savePolicyAction(policy?.id ?? null, v))}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <StField id="name" label="Name" error={errors.name}>
          <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Moderate" invalid={!!errors.name} />
        </StField>
        <StField id="type" label="Kind" error={errors.type}>
          <NativeSelect id="type" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as PolicyRow["type"] })}>
            {Object.entries(CANCELLATION_TYPE_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </StField>
      </div>
      <StField id="freeCancelDays" label="Full refund if cancelled at least" error={errors.freeCancelDays} hint="Days before check-in.">
        <TextInput id="freeCancelDays" type="number" min={0} max={365} inputMode="numeric" value={v.freeCancelDays} onChange={(e) => setV({ ...v, freeCancelDays: e.target.value })} invalid={!!errors.freeCancelDays} />
      </StField>
      <StField id="summary" label="Summary" error={errors.summary} hint="One line guests see before booking.">
        <TextInput id="summary" value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} placeholder="Full refund up to 5 days before check-in." invalid={!!errors.summary} />
      </StField>
      <StField id="fullTerms" label="Full terms" optional error={errors.fullTerms}>
        <TextArea id="fullTerms" rows={4} value={v.fullTerms} onChange={(e) => setV({ ...v, fullTerms: e.target.value })} />
      </StField>
      <CheckRow id="isActive" label="Available to choose" checked={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
    </FormDialog>
  );
}

export const seasonDateText = (s: { startDate: string; endDate: string }) => `${formatISODate(s.startDate)} – ${formatISODate(addDays(s.endDate, -1))}`;

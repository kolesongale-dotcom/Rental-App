"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, CircleHelp, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { FormDialog } from "@/components/st/dialogs";
import { CheckRow, FormActions, StField, TextArea, TextInput } from "@/components/st/form";
import { EmptyRow, Pill, Section } from "@/components/st/ui";
import { Spinner } from "@/components/ui/spinner";
import { changePaymentOptionAction, savePaymentNoteAction, savePaymentOptionAction } from "../payment-actions";

type Option = { id: string; label: string; url: string | null; instructions: string | null; isActive: boolean };

/** Help lives in a pop-up, not on the page. */
export function PaymentHelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <CircleHelp aria-hidden /> How this works
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>The Payment page</DialogTitle>
            <DialogDescription>One page where tenants and guests see how to pay you. The app doesn&apos;t take payments itself.</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-2 pl-5 text-sm">
            <li>Add each way you accept money. Only the name is needed; a link (a Stripe or PayPal payment page, Venmo…) and a description (&ldquo;Zelle to …&rdquo;, &ldquo;Checks payable to …&rdquo;) are optional.</li>
            <li>Tenants reach it from <strong>Pay Online</strong> in their portal and from rent reminder emails. Guests reach it from their trip page and emails once you accept their request.</li>
            <li>Each visit shows what&apos;s being paid: the invoice number or confirmation code, and the amount, so you can match payments.</li>
            <li>A lease with its own payment link still uses that link.</li>
            <li>You still record payments by hand when they arrive. Tenants can press &ldquo;I Made a Payment&rdquo;.</li>
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NoteForm({ note }: { note: string | null }) {
  const [v, setV] = useState(note ?? "");
  const { submit, pending, errors } = useSubmit();
  return (
    <form className="space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); submit(() => savePaymentNoteAction({ note: v })); }}>
      <StField id="note" label="Note at the top of the page" optional hint="For example: “Rent is due on the 1st. Please put your invoice number in the payment note.”" error={errors.note ?? errors.form}>
        <TextArea id="note" rows={3} maxLength={1000} value={v} onChange={(e) => setV(e.target.value)} />
      </StField>
      <FormActions>
        <Button type="submit" size="sm" disabled={pending}>{pending && <Spinner />} Save Note</Button>
      </FormActions>
    </form>
  );
}

export function OptionsPanel({ options }: { options: Option[] }) {
  const [edit, setEdit] = useState<Option | "new" | null>(null);
  const [remove, setRemove] = useState<Option | null>(null);
  const { submit, pending } = useSubmit(() => setRemove(null));
  return (
    <Section
      title="Payment methods"
      count={options.length}
      description="Shown in this order."
      action={<Button size="sm" variant="ghost" onClick={() => setEdit("new")}><Plus aria-hidden /> Add method</Button>}
      flush
    >
      {options.length ? (
        <ul className="divide-y">
          {options.map((o, i) => (
            <li key={o.id} className="flex items-center gap-2 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">{o.label} {!o.isActive && <Pill>Hidden</Pill>}</p>
                {o.url && <p className="truncate text-xs text-muted-foreground"><ExternalLink className="mr-1 inline size-3" aria-hidden />{o.url}</p>}
                {o.instructions && <p className="line-clamp-2 text-xs text-muted-foreground">{o.instructions}</p>}
              </div>
              <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Move ${o.label} up`} disabled={i === 0 || pending} onClick={() => submit(() => changePaymentOptionAction(o.id, "up"))}><ArrowUp className="size-4" /></Button>
              <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Move ${o.label} down`} disabled={i === options.length - 1 || pending} onClick={() => submit(() => changePaymentOptionAction(o.id, "down"))}><ArrowDown className="size-4" /></Button>
              <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Edit ${o.label}`} onClick={() => setEdit(o)}><Pencil className="size-4" /></Button>
              <Button size="icon" variant="ghost" className="size-8 max-md:size-11" aria-label={`Remove ${o.label}`} onClick={() => setRemove(o)}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyRow>No payment methods yet. Until you add one, tenants and guests are told you&apos;ll be in touch about how to pay.</EmptyRow>
      )}
      {edit && <OptionDialog option={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {remove && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setRemove(null)}
          title={`Remove ${remove.label}?`}
          description="It disappears from the Payment page. Payments already recorded aren't affected."
          confirmLabel="Remove"
          destructive
          pending={pending}
          onConfirm={() => submit(() => changePaymentOptionAction(remove.id, "delete"))}
        />
      )}
    </Section>
  );
}

function OptionDialog({ option, onClose }: { option: Option | null; onClose: () => void }) {
  const [v, setV] = useState({ label: option?.label ?? "", url: option?.url ?? "", instructions: option?.instructions ?? "", isActive: option?.isActive ?? true });
  const { submit, pending, errors } = useSubmit(onClose);
  return (
    <FormDialog open onClose={onClose} title={option ? `Edit ${option.label}` : "Add a payment method"} description="Only the name is required." submitLabel={option ? "Save" : "Add Method"} pending={pending} formError={errors.form} onSubmit={() => submit(() => savePaymentOptionAction(option?.id ?? null, v))}>
      <StField id="label" label="Name" hint="What people see, like “Zelle”, “Pay by card” or “Check”." error={errors.label}>
        <TextInput id="label" maxLength={60} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} invalid={!!errors.label} />
      </StField>
      <StField id="url" label="Link" optional hint="The full address, starting with https://" error={errors.url}>
        <TextInput id="url" type="url" inputMode="url" maxLength={500} value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} invalid={!!errors.url} />
      </StField>
      <StField id="instructions" label="Description" optional hint="For example: “Send to payments@… and put your reference in the note.”" error={errors.instructions}>
        <TextArea id="instructions" rows={3} maxLength={1000} value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} invalid={!!errors.instructions} />
      </StField>
      <CheckRow id="isActive" label="Show on the Payment page" checked={v.isActive} onChange={(c) => setV({ ...v, isActive: c })} />
    </FormDialog>
  );
}

"use client";

import { useState } from "react";
import { FileText, Star, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { FormDialog } from "@/components/st/dialogs";
import { CheckRow, NativeSelect, StField, TextArea, TextInput } from "@/components/st/form";
import { EmptyRow, StatusBadge } from "@/components/st/ui";
import type { AgreementSettings } from "@/server/agreements";
import { assignAgreementAction, defaultAgreementAction, retireAgreementAction, updateAgreementAction, uploadAgreementAction } from "../agreement-actions";

type Kind = "long_term" | "short_term";
type Template = AgreementSettings["templates"][number];
const KIND_NOUN: Record<Kind, string> = { long_term: "long-term", short_term: "short-term" };
const ACCEPT = ".pdf,.doc,.docx,application/pdf";
const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function UploadAgreement({ kind, label = "Upload" }: { kind: Kind; label?: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: "", notes: "", makeDefault: false });
  const [file, setFile] = useState<File | null>(null);
  const { submit, pending, errors } = useSubmit(() => setOpen(false));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setV({ name: "", notes: "", makeDefault: false }); setFile(null); setOpen(true); }}>
        <Upload aria-hidden /> {label}
      </Button>
      {open && (
        <FormDialog
          open
          onClose={() => setOpen(false)}
          title={`Upload a ${KIND_NOUN[kind]} agreement`}
          description="A PDF or Word file, up to 10 MB. It's attached as it is; edit it in Word first if needed."
          submitLabel="Upload"
          pending={pending}
          formError={errors.form}
          onSubmit={() =>
            submit(() => {
              const f = new FormData();
              f.set("kind", kind);
              f.set("name", v.name);
              f.set("notes", v.notes);
              f.set("makeDefault", String(v.makeDefault));
              if (file) f.set("file", file);
              return uploadAgreementAction(f);
            })
          }
        >
          <StField id="file" label="File" error={errors.file}>
            <input id="file" type="file" accept={ACCEPT} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !v.name) setV({ ...v, name: f.name.replace(/\.[^.]+$/, "") }); }} className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm" aria-invalid={!!errors.file} />
          </StField>
          <StField id="name" label="Name" error={errors.name} hint="What staff see when choosing, e.g. “Pennsylvania lease 2027”.">
            <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} invalid={!!errors.name} />
          </StField>
          <StField id="notes" label="Notes" optional error={errors.notes}>
            <TextArea id="notes" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} maxLength={500} />
          </StField>
          <CheckRow id="makeDefault" label="Use for properties without their own choice" hint="The first agreement of each kind becomes the default anyway." checked={v.makeDefault} onChange={(c) => setV({ ...v, makeDefault: c })} />
        </FormDialog>
      )}
    </>
  );
}

function TemplateRow({ t }: { t: Template }) {
  const [edit, setEdit] = useState(false);
  const [retire, setRetire] = useState(false);
  const [v, setV] = useState({ name: t.name, notes: t.notes ?? "" });
  const { submit, pending, errors } = useSubmit(() => { setEdit(false); setRetire(false); });
  const retired = !!t.retiredAt;
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <FileText className="hidden size-5 shrink-0 text-muted-foreground sm:block" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <span className={retired ? "text-muted-foreground" : undefined}>{t.name}</span>
          {t.isDefault && <StatusBadge tone="success" label="Default" />}
          {retired && <StatusBadge tone="neutral" label="Retired" />}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {t.file.originalName} · {kb(t.file.sizeBytes)} · uploaded {new Date(t.createdAt).toLocaleDateString("en-US")}
          {!retired && ` · ${t.used === 0 ? "not chosen by a property" : `chosen by ${t.used} ${t.used === 1 ? "property" : "properties"}`}`}
          {t._count.stayAgreements > 0 && ` · on ${t._count.stayAgreements} ${t._count.stayAgreements === 1 ? "stay" : "stays"}`}
        </p>
        {t.notes && <p className="mt-1 text-xs text-muted-foreground">{t.notes}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline"><a href={`/api/files/${t.file.id}`} target="_blank" rel="noopener noreferrer">Open</a></Button>
        {!retired && (
          <>
            {!t.isDefault && <Button size="sm" variant="ghost" disabled={pending} onClick={() => submit(() => defaultAgreementAction(t.id))}><Star aria-hidden /> Make default</Button>}
            <Button size="sm" variant="ghost" onClick={() => { setV({ name: t.name, notes: t.notes ?? "" }); setEdit(true); }}>Rename</Button>
            <Button size="sm" variant="ghost" onClick={() => setRetire(true)}>Retire</Button>
          </>
        )}
      </div>
      {edit && (
        <FormDialog open onClose={() => setEdit(false)} title="Rename agreement" submitLabel="Save" pending={pending} formError={errors.form} onSubmit={() => submit(() => updateAgreementAction(t.id, v))}>
          <StField id="name" label="Name" error={errors.name}>
            <TextInput id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} invalid={!!errors.name} />
          </StField>
          <StField id="notes" label="Notes" optional error={errors.notes}>
            <TextArea id="notes" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} maxLength={500} />
          </StField>
        </FormDialog>
      )}
      <ConfirmDialog
        open={retire}
        onOpenChange={setRetire}
        title={`Retire “${t.name}”?`}
        description={`It won't be offered or attached any more.${t.used ? ` The ${t.used === 1 ? "property" : `${t.used} properties`} using it will use the default instead.` : ""} Leases and stays that already have it keep their copy.`}
        confirmLabel="Retire"
        destructive
        pending={pending}
        onConfirm={() => submit(() => retireAgreementAction(t.id))}
      />
    </li>
  );
}

export function TemplateList({ templates, kind }: { templates: Template[]; kind: Kind }) {
  const current = templates.filter((t) => !t.retiredAt);
  const retired = templates.filter((t) => t.retiredAt);
  return (
    <>
      {current.length ? <ul className="divide-y">{current.map((t) => <TemplateRow key={t.id} t={t} />)}</ul> : <EmptyRow>{kind === "short_term" ? "None yet. Stays use the built-in wording until you upload one." : "None yet. New leases start without an attached agreement."}</EmptyRow>}
      {retired.length > 0 && (
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-muted-foreground max-md:min-h-11">Retired ({retired.length})</summary>
          <ul className="divide-y border-t">{retired.map((t) => <TemplateRow key={t.id} t={t} />)}</ul>
        </details>
      )}
    </>
  );
}

export function PropertyChoice({ propertyId, propertyName, kind, value, templates }: { propertyId: string; propertyName: string; kind: Kind; value: string | null; templates: Template[] }) {
  const { submit, pending } = useSubmit();
  const current = templates.filter((t) => t.kind === kind && !t.retiredAt);
  const def = current.find((t) => t.isDefault);
  return (
    <NativeSelect
      aria-label={`${KIND_NOUN[kind]} agreement for ${propertyName}`}
      value={value ?? ""}
      disabled={pending || current.length === 0}
      onChange={(e) => submit(() => assignAgreementAction(propertyId, { kind, templateId: e.target.value || null }))}
    >
      <option value="">{def ? `Default: ${def.name}` : current.length ? "Default (none set)" : kind === "short_term" ? "Built-in wording" : "None uploaded"}</option>
      {current.map((t) => (
        <option key={t.id} value={t.id}>{t.name}</option>
      ))}
    </NativeSelect>
  );
}

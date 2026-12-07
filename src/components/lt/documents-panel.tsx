"use client";

import { useRef, useState } from "react";
import { Download, EllipsisVertical, ExternalLink, Pencil, Trash2, Upload, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type TableColumn } from "@/components/data-table";
import { FilterBar } from "@/components/data-table/filter-bar";
import type { PageInfo } from "@/components/data-table/pagination";
import { SearchInput } from "@/components/data-table/search-input";
import { useTable } from "@/components/data-table/use-table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { formatDateTime } from "@/components/shared/format";
import type { DocumentRow, OwnerKind } from "@/server/lt/documents";
import { deleteDocumentAction, updateDocumentAction, uploadDocumentAction } from "@/app/(staff)/lt/actions";
import { Field, FormSheet, useSubmit } from "./form";

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  lease_agreement: "Lease agreement",
  addendum: "Addendum",
  id_document: "ID document",
  insurance: "Insurance",
  notice: "Notice",
  inspection: "Inspection",
  receipt: "Receipt",
  photo: "Photo",
  other: "Other",
};

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx";
const MAX = 10 * 1024 * 1024;

export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const fileHref = (d: DocumentRow, download = false) => `/api/files/${d.fileId}${download ? "?download=1" : ""}`;

function TypeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id="type" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(DOCUMENT_TYPE_LABELS).map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ShareBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor="sharedWithTenant" className="flex items-start gap-3 text-sm">
      <Checkbox id="sharedWithTenant" checked={checked} onCheckedChange={(c) => onChange(c === true)} className="mt-0.5" />
      <span>
        Share with the tenant
        <span className="block text-muted-foreground">They can download it in the tenant portal.</span>
      </span>
    </label>
  );
}

export function UploadDocumentSheet({
  owner,
  shareable,
  defaultType = "other",
  open,
  onOpenChange,
}: {
  owner: { kind: OwnerKind; id: string };
  shareable: boolean;
  defaultType?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [v, setV] = useState({ type: defaultType, title: "", sharedWithTenant: false });
  const { submit, pending, errors, setErrors } = useSubmit(() => onOpenChange(false));
  const tooBig = !!file && file.size > MAX;
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Upload Document"
      description="PDF, JPG, PNG or Word, up to 10 MB."
      pending={pending}
      submitLabel="Upload"
      formError={errors.form}
      onSubmit={() => {
        if (!file) return setErrors({ file: "Choose a file." });
        if (tooBig) return setErrors({ file: "Files can be up to 10 MB." });
        const f = new FormData();
        f.set("ownerKind", owner.kind);
        f.set("ownerId", owner.id);
        f.set("type", v.type);
        f.set("title", v.title);
        f.set("sharedWithTenant", String(shareable && v.sharedWithTenant));
        f.set("file", file);
        submit(() => uploadDocumentAction(f));
      }}
    >
      <Field id="file" label="File" error={errors.file ?? (tooBig ? "Files can be up to 10 MB." : undefined)}>
        <Input
          ref={fileRef}
          id="file"
          type="file"
          accept={ACCEPT}
          aria-invalid={!!errors.file || tooBig}
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            if (f && !v.title) setV((p) => ({ ...p, title: f.name.replace(/\.[^.]*$/, "") }));
          }}
        />
      </Field>
      <Field id="title" label="Name" error={errors.title} optional hint="Defaults to the file name.">
        <Input id="title" value={v.title} onChange={(e) => setV((p) => ({ ...p, title: e.target.value }))} />
      </Field>
      <Field id="type" label="Type" error={errors.type}>
        <TypeSelect value={v.type} onChange={(type) => setV((p) => ({ ...p, type }))} />
      </Field>
      {shareable && <ShareBox checked={v.sharedWithTenant} onChange={(sharedWithTenant) => setV((p) => ({ ...p, sharedWithTenant }))} />}
    </FormSheet>
  );
}

function EditDocumentSheet({ doc, shareable, open, onOpenChange }: { doc: DocumentRow; shareable: boolean; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = useState({ title: doc.title, type: doc.type as string, sharedWithTenant: doc.sharedWithTenant });
  const { submit, pending, errors } = useSubmit(() => onOpenChange(false));
  const canShare = shareable && (doc.owner === "tenant" || doc.owner === "lease");
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Edit Document"
      description={doc.fileName}
      pending={pending}
      formError={errors.form}
      onSubmit={() => submit(() => updateDocumentAction(doc.id, { ...v, sharedWithTenant: canShare && v.sharedWithTenant }))}
    >
      <Field id="title" label="Name" error={errors.title}>
        <Input id="title" value={v.title} onChange={(e) => setV((p) => ({ ...p, title: e.target.value }))} aria-invalid={!!errors.title} />
      </Field>
      <Field id="type" label="Type" error={errors.type}>
        <TypeSelect value={v.type} onChange={(type) => setV((p) => ({ ...p, type }))} />
      </Field>
      {canShare && <ShareBox checked={v.sharedWithTenant} onChange={(sharedWithTenant) => setV((p) => ({ ...p, sharedWithTenant }))} />}
    </FormSheet>
  );
}

/** Documents tab for a tenant, lease, property or ticket (OpenKOS workspace Documents tab). */
export function DocumentsPanel({
  owner,
  rows,
  info,
  params,
  canEdit,
  shareable,
  showAttachedTo = false,
  defaultType,
  emptyMessage = "No documents yet.",
}: {
  owner: { kind: OwnerKind; id: string };
  rows: DocumentRow[];
  info: PageInfo;
  params: Record<string, string>;
  canEdit: boolean;
  shareable: boolean;
  showAttachedTo?: boolean;
  defaultType?: string;
  emptyMessage?: string;
}) {
  const table = useTable({ params, defaults: { sort: "-uploaded", per_page: "15", page: "1" } });
  const [uploading, setUploading] = useState(false);
  const [action, setAction] = useState<{ doc: DocumentRow; kind: "edit" | "delete" } | null>(null);
  const del = useSubmit(() => setAction(null));
  const columns: TableColumn<DocumentRow>[] = [
    {
      key: "title",
      label: "Name",
      sortable: true,
      render: (d) => (
        <div className="min-w-0">
          <a href={fileHref(d)} target="_blank" rel="noopener" className="truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
            {d.title}
          </a>
          <p className="truncate text-xs text-muted-foreground">
            {d.fileName}
            {showAttachedTo && d.owner !== owner.kind ? ` · ${d.attachedTo}` : ""}
          </p>
        </div>
      ),
    },
    { key: "type", label: "Type", sortable: true, className: "text-muted-foreground whitespace-nowrap", render: (d) => DOCUMENT_TYPE_LABELS[d.type] ?? d.type },
    ...(shareable
      ? [
          {
            key: "_shared",
            label: "Tenant",
            className: "text-muted-foreground",
            render: (d: DocumentRow) =>
              d.sharedWithTenant ? (
                <span className="inline-flex items-center gap-1 text-xs">
                  <Users className="size-3.5" /> Shared
                </span>
              ) : (
                "—"
              ),
          },
        ]
      : []),
    { key: "size", label: "Size", sortable: true, className: "text-muted-foreground whitespace-nowrap tabular-nums", render: (d) => fileSize(d.sizeBytes) },
    {
      key: "uploaded",
      label: "Uploaded",
      sortable: true,
      className: "text-muted-foreground whitespace-nowrap",
      render: (d) => (
        <>
          {formatDateTime(d.createdAt)}
          {d.uploadedBy && <span className="block text-xs">{d.uploadedBy}</span>}
        </>
      ),
    },
    {
      key: "_actions",
      label: "",
      className: "w-12",
      render: (d) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${d.title}`}>
              <EllipsisVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem asChild>
              <a href={fileHref(d)} target="_blank" rel="noopener">
                <ExternalLink className="size-4" /> Open
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={fileHref(d, true)}>
                <Download className="size-4" /> Download
              </a>
            </DropdownMenuItem>
            {canEdit && d.owner === owner.kind && (
              <>
                <DropdownMenuItem onSelect={() => setAction({ doc: d, kind: "edit" })}>
                  <Pencil className="size-4" /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => setAction({ doc: d, kind: "delete" })}>
                  <Trash2 className="size-4" /> Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
  return (
    <>
      <div className="flex flex-col gap-4">
        {canEdit && (
          <div className="flex justify-end">
            <Button onClick={() => setUploading(true)}>
              <Upload className="size-4" /> Upload Document
            </Button>
          </div>
        )}
        <FilterBar
          filters={[{ key: "type", label: "Types", options: Object.entries(DOCUMENT_TYPE_LABELS).map(([value, label]) => ({ value, label })) }]}
          activeFilters={table.activeFilters}
          activeFilterCount={table.activeFilterCount}
          onToggleOption={table.toggleFilterOption}
          onClearAll={table.clearAllFilters}
          searchInput={<SearchInput value={table.searchValue} onChange={table.onSearchChange} onClear={table.clearSearch} placeholder="Search documents..." />}
        />
        <DataTable
          columns={columns}
          rows={rows}
          currentSort={params.sort}
          onSort={table.toggleSort}
          onRowClick={(d) => window.open(fileHref(d), "_blank", "noopener")}
          info={info}
          onPageChange={table.goToPage}
          onPerPageChange={table.setPerPage}
          noun="documents"
          pending={table.pending}
          empty={{ message: table.searchValue || table.activeFilterCount ? "No documents match your search." : emptyMessage }}
        />
      </div>
      {uploading && <UploadDocumentSheet owner={owner} shareable={shareable} defaultType={defaultType} open onOpenChange={setUploading} />}
      {action?.kind === "edit" && <EditDocumentSheet doc={action.doc} shareable={shareable} open onOpenChange={(o) => !o && setAction(null)} />}
      {action?.kind === "delete" && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setAction(null)}
          title="Delete document"
          description={
            <>
              Delete <span className="font-medium">{action.doc.title}</span>? The file is removed and can&apos;t be recovered.
            </>
          }
          confirmLabel="Delete"
          destructive
          pending={del.pending}
          onConfirm={() => del.submit(() => deleteDocumentAction(action.doc.id))}
        />
      )}
    </>
  );
}

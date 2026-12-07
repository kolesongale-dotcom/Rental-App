import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { storage } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "./errors";

/**
 * Uploaded files. The type is decided from the file's first bytes, never
 * from the browser's claim or the name alone, and only these types are kept
 * (OpenKOS: pdf, jpg, jpeg, png, doc, docx; 10 MB).
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx,application/pdf,image/jpeg,image/png";

type Kind = { mime: string; ext: string };

const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

export function sniffFile(bytes: Uint8Array, name: string): Kind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: "pdf" }; // %PDF-
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (starts(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  // Word: .docx is a zip, .doc an OLE compound file. Both are kept only with the matching name.
  if (ext === "docx" && starts(bytes, [0x50, 0x4b, 0x03, 0x04]))
    return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  if (ext === "doc" && starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return { mime: "application/msword", ext: "doc" };
  return null;
}

/** File names are shown and used for downloads: keep them short and plain. */
export function cleanName(name: string, ext: string) {
  const base = (name.split(/[\\/]/).pop() ?? "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\w .()-]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return `${base || "file"}.${ext}`;
}

/** Read and check an upload from a form. */
export async function readUpload(value: FormDataEntryValue | null, field = "file") {
  if (!value || typeof value === "string" || value.size === 0) throw new ValidationError("Choose a file.", field);
  if (value.size > MAX_UPLOAD_BYTES) throw new ValidationError("Files can be up to 10 MB.", field);
  const bytes = new Uint8Array(await value.arrayBuffer());
  const kind = sniffFile(bytes, value.name);
  if (!kind) throw new ValidationError("Use a PDF, JPG, PNG or Word file.", field);
  return { bytes, kind, name: cleanName(value.name, kind.ext) };
}

export type Upload = Awaited<ReturnType<typeof readUpload>>;

/**
 * Put the bytes in storage, then insert the StoredFile row with `insert`
 * (a scoped client or transaction). If the insert fails the blob is removed.
 */
export async function saveUpload(
  insert: { storedFile: { create: (args: { data: Prisma.StoredFileUncheckedCreateInput; select: { id: true } }) => Promise<{ id: string }> } },
  companyId: string,
  up: Upload,
  by: { userId?: string | null; tenantId?: string | null },
) {
  const key = `${companyId}/${new Date().getUTCFullYear()}/${randomBytes(16).toString("hex")}.${up.kind.ext}`;
  const store = storage();
  await store.put(key, up.bytes, up.kind.mime);
  try {
    return await insert.storedFile.create({
      data: {
        companyId,
        storageKey: key,
        originalName: up.name,
        mimeType: up.kind.mime,
        sizeBytes: up.bytes.byteLength,
        sha256: createHash("sha256").update(up.bytes).digest("hex"),
        uploadedById: by.userId ?? null,
        uploadedByTenantId: by.tenantId ?? null,
      },
      select: { id: true },
    });
  } catch (e) {
    await store.delete(key).catch(() => {});
    throw e;
  }
}

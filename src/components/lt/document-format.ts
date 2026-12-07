/** Shared by the staff documents panel and the tenant portal (plain module: usable from server pages). */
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

export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

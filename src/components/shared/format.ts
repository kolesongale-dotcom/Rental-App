/** Display helpers. Dates are stored UTC and shown in the company time zone. */
export const COMPANY_TZ = "America/New_York";

export function formatDateTime(iso: string | Date | null | undefined, timeZone = COMPANY_TZ) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(typeof iso === "string" ? new Date(iso) : iso);
}

export function formatDate(iso: string | Date | null | undefined, timeZone = COMPANY_TZ) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "2-digit", day: "2-digit", year: "numeric" }).format(
    typeof iso === "string" ? new Date(iso) : iso,
  );
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

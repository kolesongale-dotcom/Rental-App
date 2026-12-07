/**
 * Permission catalog. Format `area.action`. Pure data: safe to import anywhere.
 * Groups drive the role form (one section per group) and the launcher/module
 * visibility (a module shows when the user holds any permission in its group).
 */

export type PermissionDef = { key: string; label: string; description: string };
export type PermissionGroup = { key: GroupKey; label: string; permissions: PermissionDef[] };
export type GroupKey = "admin" | "portfolio" | "lt" | "st";

const p = (key: string, label: string, description: string): PermissionDef => ({ key, label, description });

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    key: "admin",
    label: "Administration",
    permissions: [
      p("users.view", "View users", "See staff accounts, their roles and property access"),
      p("users.invite", "Invite users", "Send invitations to new staff"),
      p("users.update", "Edit users", "Change a user's role and assigned properties"),
      p("users.disable", "Disable users", "Turn off a user's access and sign them out"),
      p("roles.manage", "Manage roles", "Create, edit, clone and delete custom roles"),
      p("settings.manage", "Company settings", "Edit company details and defaults"),
      p("exports.run", "Run exports", "Download Excel-friendly CSV exports"),
      p("exports.mapping", "Export categories", "Edit the export category mapping"),
      p("audit.view", "View audit log", "See the record of sensitive actions"),
    ],
  },
  {
    key: "portfolio",
    label: "Properties",
    permissions: [
      p("properties.all", "All properties", "Access every property, including new ones"),
      p("properties.view", "View properties", "See properties and their details"),
      p("properties.create", "Create properties", "Add new properties"),
      p("properties.update", "Edit properties", "Change property details"),
      p("properties.delete", "Delete properties", "Archive or delete properties"),
      p("units.view", "View units", "See units and their details"),
      p("units.create", "Create units", "Add units to a property"),
      p("units.update", "Edit units", "Change unit details and status"),
      p("units.delete", "Delete units", "Archive or delete units"),
    ],
  },
  {
    key: "lt",
    label: "Long-Term Rentals",
    permissions: [
      p("lt.dashboard.view", "Dashboard", "See the long-term dashboard"),
      p("leases.view", "View leases", "See leases and their terms"),
      p("leases.create", "Create leases", "Start new leases"),
      p("leases.update", "Edit leases", "Change lease terms"),
      p("leases.renew", "Renew leases", "Renew a lease for a new term"),
      p("leases.move_out", "Move out", "End a lease and record move-out"),
      p("leases.delete", "Delete leases", "Delete draft leases"),
      p("tenants.view", "View tenants", "See tenant profiles"),
      p("tenants.create", "Create tenants", "Add tenants"),
      p("tenants.update", "Edit tenants", "Change tenant details"),
      p("tenants.delete", "Delete tenants", "Delete tenants with no lease history"),
      p("tenants.invite", "Invite tenants", "Send tenant portal invitations"),
      p("invoices.view", "View invoices", "See rent invoices and balances"),
      p("invoices.adjust", "Adjust invoices", "Add charges, credits and discounts"),
      p("invoices.void", "Void invoices", "Void an invoice"),
      p("payments.view", "View payments", "See recorded payments"),
      p("payments.create", "Record payments", "Record a payment received"),
      p("payments.verify", "Verify payments", "Confirm or reject tenant-reported payments"),
      p("payments.void", "Void payments", "Void a recorded payment"),
      p("reminders.send", "Send reminders", "Send rent reminders by email"),
      p("maintenance.view", "View maintenance", "See maintenance requests"),
      p("maintenance.create", "Create maintenance", "Log maintenance requests"),
      p("maintenance.update", "Update maintenance", "Change status and notes"),
      p("maintenance.assign", "Assign maintenance", "Assign requests to staff"),
      p("maintenance.delete", "Delete maintenance", "Delete maintenance requests"),
      p("inspections.view", "View inspections", "See inspections"),
      p("inspections.create", "Create inspections", "Schedule inspections"),
      p("inspections.update", "Edit inspections", "Fill in inspection results"),
      p("inspections.complete", "Complete inspections", "Mark inspections complete"),
      p("inspection_templates.manage", "Inspection templates", "Manage checklist templates"),
      p("expenses.view", "View expenses", "See property expenses"),
      p("expenses.create", "Record expenses", "Add expenses"),
      p("expenses.update", "Edit expenses", "Change expenses"),
      p("expenses.void", "Void expenses", "Void an expense"),
      p("lt.reports.view", "Reports", "See long-term reports"),
    ],
  },
  {
    key: "st",
    label: "Short-Term Rentals",
    permissions: [
      p("st.today.view", "Today", "See the short-term dashboard"),
      p("listings.view", "View listings", "See listings"),
      p("listings.manage", "Manage listings", "Create and edit listings"),
      p("calendar.view", "View calendar", "See the availability calendar"),
      p("calendar.manage", "Manage calendar", "Block and release dates"),
      p("rates.view", "View rates", "See rate plans and prices"),
      p("rates.manage", "Manage rates", "Edit rate plans and prices"),
      p("reservations.view", "View reservations", "See reservations"),
      p("reservations.manage", "Manage reservations", "Create, change and cancel reservations"),
      p("guests.view", "View guests", "See guest profiles"),
      p("guests.manage", "Manage guests", "Edit guest profiles"),
      p("messages.view", "View messages", "Read guest messages"),
      p("messages.manage", "Send messages", "Reply to guests"),
      p("tasks.view", "View tasks", "See cleaning and turnover tasks"),
      p("tasks.manage", "Manage tasks", "Create and complete tasks"),
      p("st.payments.view", "View payments", "See stay payments"),
      p("st.payments.manage", "Record payments", "Record and void stay payments"),
      p("st.reports.view", "Reports", "See short-term reports"),
    ],
  },
];

export const ALL_PERMISSIONS: readonly string[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((x) => x.key));
const PERMISSION_SET = new Set(ALL_PERMISSIONS);

export function isPermission(value: string): boolean {
  return PERMISSION_SET.has(value);
}

export function groupOf(permission: string): GroupKey | undefined {
  return PERMISSION_GROUPS.find((g) => g.permissions.some((x) => x.key === permission))?.key;
}

const keysOf = (group: GroupKey) => PERMISSION_GROUPS.find((g) => g.key === group)!.permissions.map((x) => x.key);

const ADMIN_ONLY = new Set(keysOf("admin"));
const isViewish = (k: string) => k.endsWith(".view");

export type SystemRoleKey = "owner" | "admin" | "manager" | "staff";

export type SystemRoleDef = {
  key: SystemRoleKey;
  name: string;
  description: string;
  color: string;
  permissions: string[];
};

/** System roles are seeded per company; their permissions are fixed (clone to customize). */
export const SYSTEM_ROLES: SystemRoleDef[] = [
  {
    key: "owner",
    name: "Owner",
    description: "Full access, including users, roles and company settings",
    color: "#18181b",
    permissions: [...ALL_PERMISSIONS],
  },
  {
    key: "admin",
    name: "Admin",
    description: "Full access to every property and to administration",
    color: "#2563eb",
    permissions: [...ALL_PERMISSIONS],
  },
  {
    key: "manager",
    name: "Manager",
    description: "Runs day-to-day work in assigned properties; no users, roles or settings",
    color: "#059669",
    permissions: [
      ...keysOf("portfolio").filter((k) => !["properties.all", "properties.create", "properties.delete"].includes(k)),
      ...keysOf("lt"),
      ...keysOf("st"),
      "exports.run",
    ].filter((k) => k === "exports.run" || !ADMIN_ONLY.has(k)),
  },
  {
    key: "staff",
    name: "Staff",
    description: "Views assigned properties and handles maintenance, tasks and messages",
    color: "#d97706",
    permissions: [
      ...keysOf("portfolio").filter((k) => isViewish(k)),
      ...keysOf("lt").filter((k) => isViewish(k) && k !== "lt.reports.view"),
      ...keysOf("st").filter((k) => isViewish(k) && k !== "st.reports.view"),
      "maintenance.create",
      "maintenance.update",
      "tasks.manage",
      "messages.manage",
    ],
  },
];

/** Quick-start templates offered on the Create Role page. */
export const ROLE_TEMPLATES: { key: string; name: string; description: string; color: string; permissions: string[] }[] = [
  {
    key: "bookkeeper",
    name: "Bookkeeper",
    description: "Invoices, payments, expenses and exports across all properties",
    color: "#7c3aed",
    permissions: [
      "properties.all",
      "properties.view",
      "units.view",
      "lt.dashboard.view",
      "leases.view",
      "tenants.view",
      "invoices.view",
      "invoices.adjust",
      "payments.view",
      "payments.create",
      "payments.verify",
      "expenses.view",
      "expenses.create",
      "expenses.update",
      "lt.reports.view",
      "reservations.view",
      "st.payments.view",
      "st.payments.manage",
      "st.reports.view",
      "exports.run",
    ],
  },
  {
    key: "maintenance-tech",
    name: "Maintenance Tech",
    description: "Maintenance requests and inspections in assigned properties",
    color: "#0891b2",
    permissions: [
      "properties.view",
      "units.view",
      "maintenance.view",
      "maintenance.create",
      "maintenance.update",
      "inspections.view",
      "inspections.update",
      "inspections.complete",
    ],
  },
  {
    key: "cleaner",
    name: "Cleaner",
    description: "Short-term turnover tasks and the calendar",
    color: "#65a30d",
    permissions: ["properties.view", "units.view", "calendar.view", "tasks.view", "tasks.manage"],
  },
];

export const MODULE_GROUP: Record<"lt" | "st" | "admin", GroupKey> = { lt: "lt", st: "st", admin: "admin" };

export function hasAnyInGroup(permissions: ReadonlySet<string>, group: GroupKey): boolean {
  return keysOf(group).some((k) => permissions.has(k));
}

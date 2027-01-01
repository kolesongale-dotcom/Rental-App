import {
  Banknote,
  BedDouble,
  FileSignature,
  MessageSquare,
  ListChecks,
  Building2,
  CalendarCheck,
  CalendarDays,
  CircleDollarSign,
  Home,
  FileText,
  LayoutGrid,
  Receipt,
  UserRound,
  ScrollText,
  ShieldCheck,
  Users,
  Wrench,
  Wallet,
  ChartColumn,
  Mail,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { title: string; href: string; icon: LucideIcon; /** For the narrow bottom bar. */ short?: string; permission?: string; exact?: boolean };
export type NavSection = { title: string; items: NavItem[] };
export type ModuleKey = "lt" | "st" | "admin";

/**
 * Sidebar navigation per module. Only screens that exist are listed; later
 * phases add theirs (Properties, Leases, Tenants, ... per docs/inventory/screens.md).
 */
export const NAV: Record<ModuleKey, { title: string; sections: NavSection[] }> = {
  lt: {
    title: "Long-Term Rentals",
    sections: [
      { title: "OVERVIEW", items: [{ title: "Dashboard", href: "/lt", icon: LayoutGrid, exact: true, permission: "lt.dashboard.view" }] },
      {
        title: "DAILY OPERATIONS",
        items: [
          { title: "Invoices", href: "/lt/invoices", icon: Receipt, permission: "invoices.view" },
          { title: "Payments", href: "/lt/payments", icon: Banknote, permission: "payments.view" },
          { title: "Maintenance", href: "/lt/maintenance", icon: Wrench, permission: "maintenance.view" },
          { title: "Expenses", href: "/lt/expenses", icon: Wallet, permission: "expenses.view" },
          { title: "Reports", href: "/lt/reports", icon: ChartColumn, permission: "lt.reports.view" },
        ],
      },
      {
        title: "PORTFOLIO",
        items: [
          { title: "Properties", href: "/lt/properties", icon: Building2, permission: "properties.view" },
          { title: "Leases", href: "/lt/leases", icon: FileText, permission: "leases.view" },
          { title: "Tenants", href: "/lt/tenants", icon: UserRound, permission: "tenants.view" },
        ],
      },
    ],
  },
  st: {
    title: "Short-Term Rentals",
    sections: [
      { title: "Platform", items: [{ title: "Today", href: "/st", icon: CalendarCheck, exact: true }] },
      {
        title: "Stays",
        items: [
          { title: "Reservations", href: "/st/reservations", icon: BedDouble, permission: "reservations.view" },
          { title: "Calendar", href: "/st/calendar", icon: CalendarDays, permission: "calendar.view" },
          { title: "Tasks", href: "/st/tasks", icon: ListChecks, permission: "tasks.view" },
          { title: "Guests", href: "/st/guests", icon: UserRound, permission: "guests.view" },
          { title: "Messages", href: "/st/messages", icon: MessageSquare, permission: "messages.view" },
          { title: "Agreements", href: "/st/agreements", icon: FileSignature, permission: "reservations.view" },
          { title: "Booking Site", href: "/st/listings", icon: Home, permission: "listings.view" },
          { title: "Prices", href: "/st/rates", icon: CircleDollarSign, permission: "rates.view" },
          { title: "Reports", href: "/st/reports", icon: ChartColumn, permission: "st.reports.view" },
        ],
      },
    ],
  },
  admin: {
    title: "Admin",
    sections: [
      {
        title: "ADMINISTRATION",
        items: [
          { title: "Users", href: "/admin/users", icon: Users, permission: "users.view" },
          { title: "Roles & Permissions", short: "Roles", href: "/admin/roles", icon: ShieldCheck, permission: "roles.manage" },
        ],
      },
      {
        title: "SETTINGS",
        items: [
          { title: "Company", href: "/admin/company", icon: Building2, permission: "settings.manage" },
          { title: "Agreements", href: "/admin/agreements", icon: FileSignature, permission: "settings.manage" },
          { title: "Email", href: "/admin/email", icon: Mail, permission: "settings.manage" },
          { title: "Payment page", href: "/admin/payment-page", icon: Wallet, permission: "settings.manage" },
          { title: "Audit log", href: "/admin/audit-log", icon: ScrollText, permission: "audit.view" },
        ],
      },
    ],
  },
};

/** The sections of a module, with only the pages this person may open. */
export function visibleSections(module: ModuleKey, permissions: ReadonlySet<string>): NavSection[] {
  return NAV[module].sections
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.permission || permissions.has(i.permission)) }))
    .filter((s) => s.items.length > 0);
}

/** A module is offered (launcher, top bar) only if the user may use it and can open at least one of its pages. */
export function canOpenModule(permissions: ReadonlySet<string>, module: ModuleKey, usesModule: boolean): boolean {
  if (!usesModule) return false;
  return NAV[module].sections.some((s) => s.items.some((i) => !i.permission || permissions.has(i.permission)));
}

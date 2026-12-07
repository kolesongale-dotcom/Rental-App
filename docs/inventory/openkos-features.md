# OpenKOS feature inventory → Long-Term module

Reference: `../OpenKos` (Laravel 13 + React 19/Inertia 3 + shadcn/Tailwind 4, Apache-2.0, "MVP / v0.1 Alpha").
Built for Indonesian *kos* (boarding houses). Legend: **Keep** = port behavior and UI; **Adapt** = keep but change for U.S. / our stack; **Drop** = not built (reason given); **Later** = not in Phases 1–5 unless asked.

## Core domain
| Feature | What it does in OpenKOS | Decision | Notes |
|---|---|---|---|
| Properties | CRUD, soft delete/restore, active flag, region/city, property type (boarding_house/apartment/villa/hostel/hotel), rental mode (unit / whole_property / hybrid), gallery, amenities ("facilities"), publication fields | **Adapt** | U.S. address (street, unit, city, state, ZIP), no region/city tables. Property types become U.S. ones (single-family, duplex, multifamily, condo, townhouse, other). A property may hold LT and ST units. |
| Units | CRUD, capacity, status (available/occupied/maintenance/unavailable), slug, unit type link, gallery, amenities | **Keep** | Unit gets `kind: long_term \| short_term` (brief §7). Status machine kept for LT units. |
| Unit types | Shared unit templates per property with default rates and public listing | **Drop** | Kos-scale bulk inventory; 3 units don't need it. Rates live on the unit/lease. Can return later without redesign. |
| Unit rates / property rates / unit-type rates | Rate history per billing interval, currency-specific, hierarchy for defaults | **Adapt** | Keep one "asking rent" history per unit (`UnitRate`: amount, interval, effective dates). USD only. Lease snapshots the rent at signing. |
| Leases | Unit lease or whole-property lease; dates; rent; billing interval (day/week/month/year) and count; billing strategy (advance/arrears); due day; deposit; reference number with prefix; primary + co-tenants (`lease_tenant`); status active/expired/terminated/renewed; previous_lease link | **Keep** | U.S. default: monthly, advance, due on the 1st. Keep whole-property leases (single-family homes are whole-property). Add `Occupant` (non-signing household members) per brief §7. |
| Lease lifecycle actions | Create (sheet), edit, renew (new lease linked to previous; deposit handling carry-forward / refund-and-collect-new / forfeit), move out (reason, date, deposit settlement), move to another unit, terminate | **Keep** | Deposit settlement with itemized deductions kept (U.S. states require itemized deposit statements). |
| Deposit settlements | Settlement + deductions on move-out | **Keep** | Adds "statement sent on" date for state deadlines. |
| Multi-tenant occupancy | Capacity, primary tenant, partial move-in/out | **Keep** | Capacity = max occupants on lease. |
| Tenants | CRUD, phone (E.164), documents (KTP/passport/lease/supporting/other), app access status, invite / resend / disable portal access | **Adapt** | Document types → Government ID, Lease, Proof of income, Renter's insurance, Other. No SSN storage. |
| Rent schedule | `Lease::schedule()` computes periods (not stored) | **Keep** | Pure function, unit tested. |
| Invoice generation | Daily 01:00, 2-month horizon, idempotent via unique (lease, period_start), line items, also runs inside create/renew/transfer | **Keep** | Same idempotency key. Plus brief §8.5: append-only, void + adjustment records instead of edits. |
| Invoices | Status pending/partial/paid/overdue/cancelled/void, `amount_paid` recalculated from confirmed payments; print + PDF download; signed public pay link (`/pay/invoices/{token}`) | **Keep** (print/PDF), **Later** (signed pay link, needs online payments) | |
| Late fees | Not in OpenKOS | **New** | `LateFeeRule` per property or lease: grace days, flat and/or percent, max cap; posted as an adjustment line on an idempotent run. Flag: state law caps vary (see risks). |
| Payments | Record against an invoice: method (cash/transfer/ewallet/gateway/other), proof upload, pending→confirmed/cancelled verification, partials, overpayment rejected | **Adapt** | Methods → Cash, Check, ACH/bank transfer, Zelle, Venmo, Money order, Other. Check number field. Append-only: reject = cancelled status, never delete. |
| Payment allocations | One payment split across invoices | **Keep** | Needed for "tenant paid two months at once". |
| Collection queue ("Billing", `/dashboard/rent`) | Tabs All / Overdue / Due today / Upcoming / Pending review / Partial / Paid; metrics; record payment from queue | **Keep** | Becomes our **Invoices** page (launcher sub-page). |
| Payment gateways / attempts / reconciliation / webhooks | Xendit plugin, provider-independent attempt lifecycle | **Drop** | The app takes no payments (D-020). Replaced by a pasted payment link per lease/invoice shown as a Pay button in the tenant portal. |
| Rent reminders | Upcoming / due today / overdue intervals, daily 08:00, dedup log, manual "send reminder" from lease, editable template, channels | **Adapt** | WhatsApp → **email** (log driver in dev, SMTP in prod). Keep the pluggable `NotificationDriver` seam (SMS later). |
| Lease expiration notifications | Daily 08:05 | **Keep** | Email to staff. |
| Maintenance tickets | Reference no., priority (low/medium/high/urgent), status reported→in_progress→resolved / cancelled, assignee, optional unit blocking with tenant move dialog | **Keep** | Add photo uploads (brief §6). |
| Inspections | Templates with items, inspections per property/unit/lease (move-in/move-out/routine), item condition good/fair/damaged/n/a, photos, complete | **Keep** | Move-in/move-out checklists matter for U.S. deposit disputes. |
| Expenses | Categories, receipt upload, void (not delete), recurring expenses (pause/resume, daily 01:05 generation) | **Keep** | Categories seeded with Schedule E lines (advertising, cleaning & maintenance, insurance, mortgage interest, repairs, supplies, taxes, utilities…). Each category maps to an export category for the Excel model (D-024). |
| Utilities (meters & readings, billed as invoice lines) | Per-unit meters, readings, corrections | **Drop** | Uncommon in U.S. small landlords (tenants pay utilities directly). Can add as a recurring charge line later. |
| Documents | Tenant documents, lease documents, property documents tabs | **Keep** | Private storage, permission-checked download. |
| Dashboard overview | Metrics, operational briefing, property overview cards, quick-create sheets | **Keep** | |
| Financial dashboard | Revenue / expenses / NOI, cash collected / net cash flow, trend chart, expense breakdown | **Keep** | Our **Reports** page for LT. |
| Applications (rental applications from public listing) | Applicant portal, status new/reviewing/accepted/rejected/withdrawn, convert to tenant | **Later** | Not asked for. U.S. applications bring screening/FCRA duties. |
| Public listing portal + SEO page | Public property and unit-type pages | **Drop** | LT vacancies are advertised elsewhere (Zillow etc.). ST has its own guest site. |
| Data transfer (CSV import/export of properties, units, tenants, rates, expenses) | Preview + commit import, templates | **Adapt** | Exports move to Admin → Exports as Excel-friendly CSV (D-024). Import: **Drop** (owner confirmed). |
| Users | Invite staff (activation link), roles, property access (`property_user`), reset password, resend invite, disable | **Keep** | Lives in Admin module. |
| Roles & permissions | Spatie roles, owner bypass, custom roles with clone, description and color | **Keep** | Unified permission list across modules (see data model). |
| Settings | General (site name, country, timezone, currency), mail, reminders, WhatsApp, payment gateway, property types, expense categories, amenities, plugins, profile, security, about | **Adapt** | Company settings (name, address, time zone, logo), Mail, Reminders, Late fees, Expense categories, Amenities → Admin. WhatsApp, plugins, payment gateway, country/currency/language → drop. Default time zone America/New_York. |
| 2FA / passkeys / email verification | Fortify | **Later** | Not required by the brief; accounts are invite-only. TOTP 2FA is a cheap Phase 5 hardening add if wanted. |
| Activity log & audit log | User activity and sensitive setting changes | **Keep** | One `AuditLog` table for both modules (brief §7). |
| Notifications (in-app) | Tenant portal notifications, mark read | **Keep** | Shared `Notification` table. |
| Plugin architecture | Registries for nav, dashboard, settings, notification drivers, payment gateways | **Drop** (keep one seam) | Keep only the `NotificationDriver` interface. |
| i18n (`t()`), Indonesian, IDR / Rupiah formatting, regions | | **Drop** | English, USD, `MM/DD/YYYY`, `(555) 555-5555`. |
| Tenant portal | Dashboard (account summary, active stay, current payment, recent activity), Billing (pay/submit proof, invoice + payment history, print/download), Lease list + detail, Maintenance (create/list/show), Notifications, Profile | **Keep** | Separate session cookie and route group (brief §8.4). Plus "download documents" (brief). |

# Screen inventory and route map

Each row: reference route → what is on it → how you reach it → **our route**. "Sheet" = right-side slide-over (OpenKOS pattern); "page" = full page (Openfront pattern). Our routes are proposals for Phase 1; see `docs/DECISIONS.md` D-004 for the URL scheme.

Route groups (separate layouts and, for portals, separate sessions):
- `/(auth)` landlord sign-in, `/` launcher, `/lt/**` Long-Term, `/st/**` Short-Term, `/admin/**` Admin, `/me/**` own profile
- `/portal/**` tenant portal (tenant session)
- `/stay/**` guest site (guest session / token links)
- `/api/**` iCal feeds, cron, files, health

---

## A. Shared / new screens (no reference → ui-ux-pro-max design system)
| Our route | Contents | Reached from |
|---|---|---|
| `/login` | Email, password, "Forgot password?" link; rate-limited. Visual: OpenKOS `auth-simple-layout` (centered, logo, title, description). | Any landlord URL when signed out |
| `/forgot-password`, `/reset-password/[token]` | Request link; set new password (OpenKOS screens) | Login |
| `/invite/[token]` | Accept staff invitation: name, password (OpenKOS `accept-invitation`) | Email link |
| `/` | **Launcher** (§5 of brief): greeting, subtitle, cards LT / ST / Admin, hidden if no permission | After login; "Home" in top bar |
| Top bar (all `/lt`, `/st`, `/admin`, `/me`) | Home, module switcher, property switcher, notifications, user menu | Always |
| `/me/profile`, `/me/security`, `/me/appearance` | Name, email, phone; change password; light/dark/system (OpenKOS settings pages) | User menu |
| `/admin` | Admin home: links to sections below | Launcher card 3 |
| `/admin/users`, `/admin/users/[id]` | Users table (OpenKOS `users/index` + `UserDetailSheet`, `UserFormSheet`), detail with tabs (overview, property access, activity); invite, resend invite, reset password, disable | Admin |
| `/admin/roles`, `/admin/roles/new`, `/admin/roles/[id]`, `/admin/roles/[id]/edit` | OpenKOS roles pages: list with status badges (system/custom), create/edit permission matrix grouped by module, clone | Admin |
| `/admin/company` | Company name, address, phone, time zone, logo, guest-site identity and accent hue (from Openfront Store Settings) | Admin |
| `/admin/notifications` | Mail driver status (log / SMTP), rent reminder schedule and template, late-fee defaults | Admin |
| `/admin/catalog` | Expense categories, amenities, property types (OpenKOS settings sheets) | Admin |
| `/admin/exports` | Pick dataset (invoices, payments, expenses, reservations), date range, property; download QuickBooks-style CSV; export history (`ExportJob`) | Admin, and "Export" buttons on list pages |
| `/admin/exports/mapping` | Account mapping table: our category → QuickBooks account name / class | Exports |
| `/admin/audit-log` | Filterable log: who, what, record, when, before/after | Admin |

## B. Long-Term module (OpenKOS → `/lt`)
Sidebar (kept from OpenKOS, renamed items to match launcher): OVERVIEW Dashboard, Reports · DAILY OPERATIONS Invoices (Collection queue), Payments, Maintenance, Expenses ▸ (All, Recurring), Inspections ▸ (All, Templates) · PORTFOLIO Properties, Leases, Tenants.

| OpenKOS route (page file) | Contents | Reached from | Our route |
|---|---|---|---|
| `/dashboard` (`dashboard/overview`) | Title + quick actions (new property / tenant / ticket sheets); 5 metric cards; operational briefing; property overview cards; activity feed | Sidebar "Dashboard", launcher | `/lt` |
| `/dashboard/rent` (`dashboard/rent`, "Collection Queue") | Metric cards; tabs All / Overdue / Due today / Upcoming / Pending review / Partial / Paid; table Lease, Tenant, Status, Amount, Outstanding, Due; `InvoiceDetailSheet`; `QueuePaymentSheet` | Sidebar "Billing" | `/lt/invoices` |
| — (new; OpenKOS lists payments only per lease) | Global payments table (date, tenant, lease, invoice, method, amount, status), filters, verify pending proofs; `PaymentDetailSheet` | Sidebar | `/lt/payments` |
| `/dashboard/financial` | Revenue / Expenses / NOI cards, cash collected / net cash flow, trend chart, expense breakdown, period filter | Sidebar "Financial Dashboard" | `/lt/reports` |
| `/properties` | DataTable (name, address, type, units, occupancy, status), search/filter; `PropertyFormSheet` | Sidebar | `/lt/properties` |
| `/properties/{p}` + tabs Overview, Units, Pricing, Leases, Inspections, Documents (Unit Types, Listing dropped) | Workspace: header, tabs as routes | Property row | `/lt/properties/[id]`, `/units`, `/pricing`, `/leases`, `/inspections`, `/documents` |
| `/properties/{p}/units` | Units table, status badges; `UnitFormSheet`, `AssignTenantSheet`, `MoveUnitSheet` | Property tab | `/lt/properties/[id]/units` |
| `/properties/{p}/units/{u}` + tabs Overview, Rates, Maintenance, Inspections, Lease History (Utilities dropped) | Unit workspace | Unit row | `/lt/properties/[id]/units/[unitId]/...` |
| `/properties/{p}/units/{u}/leases` | Unit's leases; `LeaseDetailSheet`, `MoveOutSheet` | Unit | merged into unit "Lease History" tab |
| `/leases` | DataTable: reference (mono, pending-review dot), tenant(s) + unit, dates, rent, payment status, lease status; filters status / property / payment status; stats; row → `LeaseDetailSheet`; row menu: view, renew, move out | Sidebar | `/lt/leases` |
| `/leases/{l}` + tabs Overview, Invoices, Payments, Documents, Inspections | Lease workspace (`lease-overview`, `WorkspaceTable`s); actions renew, move out, move unit, send reminder, deposit settlement | Lease row | `/lt/leases/[id]/...` |
| `/leases/{l}/invoices/{i}` (`invoice-detail`) | Invoice header, lines, payments, proofs, record payment, print, download PDF | Lease → Invoices | `/lt/leases/[id]/invoices/[invoiceId]` |
| `/tenants` | DataTable: name, phone, unit/lease, app access badge, status; sheets: form, detail, assign unit, invite to app, documents, move out | Sidebar | `/lt/tenants` |
| `/tenants/{t}` + tabs Overview, Leases, Documents | Tenant workspace | Tenant row | `/lt/tenants/[id]/...` |
| `/maintenance-tickets` | DataTable (reference, title, property/unit, priority, status, assignee); `TicketFormSheet` (with block-unit option and occupied-unit dialog); `TicketDetailSheet` | Sidebar | `/lt/maintenance` |
| `/maintenance-tickets/{t}` | Ticket workspace (tabs), status transitions, photos | Ticket row | `/lt/maintenance/[id]` |
| `/expenses`, `/expenses/recurring` | Expense DataTable (date, category, property, vendor, amount, status active/voided), receipt; recurring list with pause/resume | Sidebar | `/lt/expenses`, `/lt/expenses/recurring` |
| `/inspections`, `/inspections/{i}`, `/inspections/templates` | List; inspection checklist with condition per item + photos + complete; template editor | Sidebar | `/lt/inspections/...` |
| `/data-transfer/*` | Import/export wizards | Settings | Replaced by `/admin/exports` (import later) |
| `/applications`, `/listings/*`, `/public-portal/seo`, settings WhatsApp / plugins / payment gateway | — | — | **Dropped** (see feature inventory) |

### Tenant portal (OpenKOS `/portal` → our `/portal`)
| OpenKOS | Contents | Our route |
|---|---|---|
| `tenants/invitations/{token}` | Accept invite, set password | `/portal/invite/[token]` |
| login (shared in OpenKOS) | Tenant sign-in, separate session | `/portal/login` (+ forgot/reset) |
| `portal/dashboard` | Account summary, active stay (lease) card, current payment card, recent activity | `/portal` |
| `portal/billing` | Payable invoices, submit payment proof sheet | `/portal/billing` |
| `portal/billing/invoices/{i}` (+ print, download) | Invoice detail, pay / submit proof | `/portal/billing/invoices/[id]` |
| `portal/billing/history/invoices`, `/payments` | Histories (paginated) | `/portal/billing/history/invoices`, `/payments` |
| `portal/leases`, `/{l}` | Lease list and detail | `/portal/lease`, `/portal/lease/[id]` |
| `portal/maintenance-tickets` (+ show) | Open requests, create sheet, detail | `/portal/maintenance`, `/[id]` |
| `portal/notifications` | In-app notifications | `/portal/notifications` |
| — (new, brief) | Documents: lease and shared files | `/portal/documents` |
| `portal/profile` | Profile, password | `/portal/profile` |

Portal sidebar (OpenKOS): OVERVIEW Dashboard · DAILY OPERATIONS Billing · PORTFOLIO Lease (+ Maintenance, Documents).

## C. Short-Term module (Openfront `/dashboard` → `/st`)
Sidebar (kept from Openfront): Dashboard(=Today) · Host operations: Properties, Listings, Calendar, Tasks · Guest operations: Reservations, Agreements, Guests, Messages · Commercial: Rates, Payments, Reports · Configuration: Channels. (Payouts, Reviews, Store Settings removed or moved; see feature inventory.)

| Openfront route | Contents | Reached from | Our route |
|---|---|---|---|
| `/dashboard` (HomePage) and `/platform/today` | Today: stat tiles (arrivals, departures, in-house, open tasks), lists of arrivals / departures / in-house, work queue callouts | Sidebar, launcher | `/st` |
| `/platform/properties`, `/create`, `/[id]` | Property list; create page form; detail with units, bedrooms/beds, listings | Sidebar | `/st/properties`, `/new`, `/[id]` |
| `/platform/listings`, `/create`, `/[id]`, `/[id]/edit` | Listing table with readiness; detail (media, amenities, rules, charges, calendar feed link, readiness score meter); create/edit full-page forms | Sidebar | `/st/listings/...` |
| `/platform/calendar` | Month view per listing (prev/next month, tabular month label), hold bars per block reason, add block form, release | Sidebar | `/st/calendar` |
| `/platform/tasks` | Task board/list by status, create form, notes, checklist, complete with evidence | Sidebar, reservation detail | `/st/tasks` |
| `/platform/reservations`, `/new`, `/[id]` | List with stat-tile filters and status tabs; operator new reservation (StayRangeField, guest picker); detail (DetailGrid: stay, guest, line items, payments, deposit, agreement, amendments, tasks, conversation; aside: status, money summary, actions) | Sidebar, calendar, Today | `/st/reservations/...` |
| `/platform/agreements`, `/[id]` | Agreement list; detail with terms snapshot, signature evidence, reissue link | Sidebar, reservation | `/st/agreements/...` |
| `/platform/guests`, `/[id]` | Guest list; profile with stays, conversations, notes | Sidebar | `/st/guests/...` |
| `/platform/inbox`, `/[id]` | Conversation list; thread with reply form | Sidebar ("Messages") | `/st/messages/...` |
| `/platform/pricing`, `/create`, `/[id]`, `/[id]/edit` | Rate plans; seasons, policies, charges (fees/taxes) | Sidebar ("Rates") | `/st/rates/...` |
| `/platform/payments`, `/[id]` | Payment records, refunds | Sidebar | `/st/payments/...` |
| `/platform/reports` | Occupancy, ADR, revenue, task health, channel evidence | Sidebar | `/st/reports` |
| `/platform/channels` | Connections; per-listing mappings with external iCal URL, export feed link, last sync, open issues; import, refresh | Sidebar | `/st/channels` |
| `/platform/payouts/**`, `/platform/reviews/**`, `/platform/store-settings` | — | — | Dropped / moved to `/admin/company` |
| `/dashboard/init`, `/signin`, `/signup`, `/reset`, `/no-access` | First admin, auth, no-access | — | Shared `/login` etc.; no-access = 403 page |

### Guest site (Openfront storefront → `/stay`)
| Openfront | Contents | Our route |
|---|---|---|
| `/` landing | Hero, featured stays, availability teaser | `/stay` |
| `/search` | Date + guests search, results cards | `/stay/search` |
| `/stays/[slug]` | Gallery, description, amenities, rules, calendar, booking panel → quote | `/stay/[slug]` |
| `/checkout/[quoteToken]` | Quote summary, guest details, agreement acceptance, reserve | `/stay/checkout/[quoteToken]` |
| `/trips`, `/trips/[token]` | Find trip by code + email; private trip page (details, agreement, cancellation request, message host) | `/stay/trips`, `/stay/trips/[token]` |
| `/agreements/[token]` | Read and sign agreement | `/stay/agreements/[token]` |
| `/messages/[token]` | Guest thread | `/stay/messages/[token]` |
| `/account`, `/account/sign-in`, `/register`, `/reset` | Optional guest account | `/stay/account/...` |
| `/help`, `/policies`, `/policies/privacy`, `/policies/terms` | Help and legal text | `/stay/help`, `/stay/policies/...` |
| `/collections/**`, `/compare` | — | Dropped |

## D. Machine endpoints
| Our route | Purpose |
|---|---|
| `/api/ical/[unitId]/[token].ics` | Tokenized availability export per ST unit (no guest data) |
| `/api/cron/[job]` | Scheduled jobs (invoices, recurring expenses, reminders, late fees, iCal import every 15 min, quote expiry); `Authorization: Bearer $CRON_SECRET` |
| `/api/files/[id]` | Private file download with permission check |
| `/api/health` | Liveness for Docker/Railway |
